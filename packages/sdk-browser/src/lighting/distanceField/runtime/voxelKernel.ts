import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import {
  VoxelKernelRefused,
  type VoxelJob,
  type VoxelKernel,
} from '../../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import {
  DISTANCE_FIELD_KERNEL_BATCH,
  DISTANCE_FIELD_KERNEL_WGSL,
  DISTANCE_FIELD_KERNEL_WORKGROUP,
} from '../../../../../sdk-core/src/lighting/distanceFieldKernel.ts'
import { withTimestamps } from '../../../diagnostic/time/gpu/encoder.ts'
import { gpuCapsOf } from '../../../gpu/core/gpuCaps.ts'
import { checkShaderModule } from '../../../gpu/core/shaderModule.ts'

/**
 * THE COMPILER'S DISTANCE-FIELD KERNEL ON THE PAGE'S DEVICE (`asset-compiler-rust/src/distance_field/gpu.rs`, whose batches this follows):
 * the program is the compiler's own text (`distanceFieldKernel.ts`), one voxel an invocation, its value written at its own rank. A job's
 * scene is uploaded once; its voxels go in chunks, one sent each image the page submits (`VoxelPace.turn`) — never waiting for the last
 * one's results, which come back one to three images later: some fly, landed in order as they come, one an image (`FLIGHT`) —, the
 * first small, each next sized to the share of an image it is given (`VoxelPace.shareMs`, `pacedChunk`) of each of the two a chunk
 * holds: the device, and the page's thread, which writes the chunk's points as the plan's worker made them (`VoxelJob.points`) and
 * hands its results on as they lie in the mapping (`land`), read where the field is assembled, off the thread — where it made the
 * points and read the results, 0.1 µs a voxel, some 8 000 voxels a chunk at 120 Hz. The page draws on both, and a build takes no more
 * of an image than that share of either — one chunk sent and one landed an image at most —, spread over as many images as it needs.
 * Where each chunk waited for the image's work done and then its results, it went one image in three.
 *
 * The thread's part is proportional to the voxels and read on the thread, no latency in it. The device's is not: a pass lasts at least as
 * long as its slowest invocation, and an invocation in the band casts its 98 rays one after the other (`field`), so a chunk pays some
 * milliseconds whatever its size — 1.5 ms on an Apple GPU from 512 voxels to 4096, 0.05 µs a voxel past that (#1598). That part, paid
 * once a chunk, shrinks no chunk: fewer and larger chunks pay it less often. A chunk is sized from what its voxels cost the device past
 * that part, the slopes of its time over its size up to the knee where they rise (`deviceVoxels`), read on the pass's own two
 * timestamps where the device times passes
 * (`timestamp-query`), resolved and read back at the head of the chunk's results, in one mapping. Sized from the whole of a chunk's
 * time, every chunk fell to the least, a thousand voxels an image, and a chart's fields were in after 33 s; sized from the time to the
 * results, which holds the read-back's latency, 25 to 65 ms whatever the chunk, the same. Where the device times nothing, or wrote
 * neither timestamp, the device's part is not read: that latency's own scatter is some twenty times the share, and a slope of it would
 * want chunks of some hundreds of thousands of voxels to stand clear of it, the hitches the share forbids. The thread's part then sizes
 * the chunk alone.
 *
 * Each chunk's results start all ones, which no voxel the kernel measures holds: a voxel a device dropped is told from one it wrote, and
 * measured again on the CPU (`landVoxels`).
 */

const WORKGROUP = DISTANCE_FIELD_KERNEL_WORKGROUP
/** A voxel's point, four floats, and its value, two words. */
const ITEM_BYTES = 16
const VALUE_BYTES = 8
/** The uniform a chunk's first invocation and count go through, padded to a `vec4`. */
const PARAMS_BYTES = 16
/** The two timestamps of a chunk's pass, nanoseconds: the head of its read-back, its values after them. */
const STAMP_BYTES = 16

const LABEL = 'distance field kernel'

/** The kernel's pipeline on `device`, asked at once, its module's compilation checked beside it: an error carries the kernel's name
 *  (`checkShaderModule`). */
async function pipelineOf(device: GPUDevice) {
  const module = device.createShaderModule({ label: LABEL, code: DISTANCE_FIELD_KERNEL_WGSL })
  const asked = device.createComputePipelineAsync({
    label: LABEL,
    layout: 'auto',
    compute: { module, entryPoint: 'field' },
  })
  const [pipeline] = await Promise.all([asked, checkShaderModule(module, LABEL)])
  return pipeline
}

/** The pipelines asked, one a device, compiled once: a refusal is the device's answer, never asked again at each image that starts
 *  what no frame waits for. */
const pipelines = new WeakMap<GPUDevice, Promise<GPUComputePipeline>>()

/** The kernel's pipeline on `device`, asked the first time: ahead, with what no frame waits for where meshes made at run time get
 *  fields (`startVoxelKernel`), else by the first build. A refusal asked ahead is no unhandled rejection: each build that awaits it
 *  says it (`runtimeFields.ts`). */
function programOf(device: GPUDevice) {
  let pipeline = pipelines.get(device)
  if (!pipeline) {
    pipelines.set(device, (pipeline = pipelineOf(device)))
    pipeline.catch(() => undefined)
  }
  return pipeline
}

/** The kernel's pipeline on `device` asked ahead, no frame waiting for it: the first build finds it made
 *  (`../frame.ts` `startDistanceFieldPrograms`). */
export const startVoxelKernel = (device: GPUDevice) => void programOf(device)

/** When a chunk of a build goes and what it may take: `turn` resolves once the page's next image is submitted — one waiter at a
 *  time, as the device measures one build at a time; it rejects with `signal`'s reason once that aborts —, and `shareMs` is the
 *  milliseconds of the device, and of the page's thread, a chunk may take of that image, none known while the refresh is not
 *  measured (`imageShareMs`): no chunk goes then. */
export interface VoxelPace {
  turn(signal?: AbortSignal): Promise<void>
  shareMs(): number | undefined
}

/** What `asked` answers while a build waits for its turn: shared, no promise is made for it. */
const WAITING: Promise<void> = Promise.resolve()

/** The pace of the page's images: `submitted()`, which the frame calls once an image's encoder went, lets the chunk waiting go; a
 *  chunk takes `shareMs()` of an image; `asked()` is held once a build waits for its turn — at once while one does —, one wait
 *  shared by all who ask, told by the next `turn`. Nothing is made by `submitted`, called every image. */
export function createImagePace(shareMs: () => number | undefined) {
  let release: (() => void) | undefined
  let asking: { told: Promise<void>; tell: () => void } | undefined
  return {
    shareMs,
    turn(signal?: AbortSignal) {
      signal?.throwIfAborted()
      const turn = new Promise<void>((resolve, reject) => {
        const abort = () => reject(signal!.reason)
        release = () => {
          signal?.removeEventListener('abort', abort)
          resolve()
        }
        signal?.addEventListener('abort', abort, { once: true })
      })
      asking?.tell()
      asking = undefined
      return turn
    },
    submitted() {
      const go = release
      release = undefined
      go?.()
    },
    asked() {
      if (release) return WAITING
      if (!asking) {
        let tell!: () => void
        const told = new Promise<void>((done) => (tell = done))
        asking = { told, tell }
      }
      return asking.told
    },
  } satisfies VoxelPace & { submitted(): void; asked(): Promise<void> }
}

/** The share of an image a build may take of the device and of the page's thread, ms: what the render scale leaves free of the
 *  display's frame, `headroomPercent` (`dynamicResolutionHeadroomPercent`, 10 by default) of its `refreshMs` — 1.7 ms at 60 Hz, 0.8 at
 *  120 —, the frame's own budget the build spends and no number of its own; a headroom of none, none (the least chunk then). Unknown
 *  while the refresh is not measured, and no chunk goes till it is: until its clock finds a period it reads the 60 Hz it assumes
 *  (`../../../frame/refreshClock.ts`, `display`), twice a 120 Hz display's share, and a share of none sent the least chunk each
 *  image, sixteen workgroups, which paid the 1.5 ms every chunk pays whatever its size (`pacedChunk`) for a hundredth of a build —
 *  seven of them on the mirror chart before its refresh was measured (#1598). A session whose image clock is the world's (`standing`:
 *  a fixed time step, a reference; `EngineContext.worldImageClock`) has no clock decide its chunks, neither the refresh nor the time a
 *  chunk took: its share stands unbounded, every chunk after the first the most a batch holds (`pacedChunk`), so two runs of one
 *  sequence of images build a field in the same images, as its frame budget stands (`sessionFrameBudget`, #1598). */
export const imageShareMs = (
  refreshMs: number | null,
  headroomPercent: number,
  standing: boolean,
) => (standing ? Infinity : refreshMs === null ? undefined : (refreshMs * headroomPercent) / 100)

/** @internal The next chunk's size, in invocations, after one of `count`, from the voxels `held` the share of one of the two a chunk
 *  holds (the device, the thread) holds — none for a share of none —: twice the count at most — a cost read low, by a clock's quantum (a
 *  tenth of a millisecond for both clocks in Chrome) or a reading's scatter, grows a chunk twofold at most —, whole workgroups, from
 *  sixteen of them — the least a build advances, whatever a voxel costs — to `most`; `most` whatever it costs where the share is
 *  unbounded (`imageShareMs`). Read by name by `voxelKernel.test.ts`. */
export function pacedChunk(count: number, held: number, shareMs: number, most: number) {
  if (shareMs === Infinity) return most
  const asked = shareMs > 0 ? Math.min(held, 2 * count) : 0
  return clamp(Math.floor(asked / WORKGROUP) * WORKGROUP, WORKGROUP * 16, most)
}

/** The most sizes a build keeps the device's time of: its smallest and the largest others. */
const KEPT_SIZES = 8

/** @internal What a build read of the device's time for its chunks: the sizes read, ascending, `KEPT_SIZES` at most — the smallest kept,
 *  the one after it let go —, the least time read at each, ms, and the least a voxel any chunk took (`readChunkTime`). Read by name by
 *  `voxelKernelKnee.test.ts`. */
export interface ChunkTimes {
  readonly sizes: number[]
  readonly ms: number[]
  least: number
}

/** @internal No time read yet. */
export const noChunkTimes = (): ChunkTimes => ({ sizes: [], ms: [], least: Infinity })

/** @internal A chunk of `voxels` read to take `ms` of the device, added to `times`: a size read again keeps its least reading, what the
 *  device did when nothing else held it — what holds it more is the scatter, never the chunk's cost. */
export function readChunkTime(times: ChunkTimes, voxels: number, ms: number) {
  const { sizes } = times
  let at = 0
  while (at < sizes.length && sizes[at] < voxels) at++
  if (sizes[at] === voxels) times.ms[at] = Math.min(times.ms[at], ms)
  else {
    sizes.splice(at, 0, voxels)
    times.ms.splice(at, 0, ms)
    if (sizes.length > KEPT_SIZES) {
      sizes.splice(1, 1)
      times.ms.splice(1, 1)
    }
  }
  times.least = Math.min(times.least, ms / voxels)
}

/**
 * @internal The voxels the device's share `shareMs` holds in a chunk past the part every chunk pays whatever its size (1.5 ms on an
 * Apple GPU, `createVoxelKernel`), from its times read. A pass's time rises with its voxels ever faster — slowly while the device runs
 * them side by side, at its full rate past that, the knee: 0.025 µs a voxel below it and 0.057 past it on the lead's ladder of the
 * mirror chart (#1598) —, so the line from the smallest size read to a larger one lies above the time between them: its slope (none
 * below, never above the least a voxel any chunk took) times a chunk's voxels bounds what they cost past that part, up to that size.
 * Past the largest size read, a voxel costs at most the least a voxel any chunk took: a pass that ran `n` voxels in `t` ms ran each in
 * `t / n` at most, the device's full rate, and a voxel past what it runs side by side costs that. Each size read gives the most voxels
 * held within the share so — those its line holds, where they are fewer than that size; else that size and those past it at that
 * least —, and the chunk takes the largest. Where the slope from below the knee was carried past it, the chunk that crossed the knee
 * took 1.35 ms past that part against a share of 0.83. While one size was read, the share at the least a voxel took — the whole of the
 * chunk's time as its voxels' —, never that size again: where the share holds about it, half of it, so a slope is read across two. A
 * reading high by its scatter makes the chunks it bounds smaller, another size's reading holding more; at the smallest, it flattens
 * every slope, and a chunk then takes the share and about that excess. Read by name by `voxelKernelKnee.test.ts`.
 */
export function deviceVoxels({ sizes, ms, least }: ChunkTimes, shareMs: number) {
  if (sizes.length === 1) {
    const held = shareMs / least
    return held >= sizes[0] && held < sizes[0] + WORKGROUP ? sizes[0] / 2 : held
  }
  let held = 0
  for (let m = 1; m < sizes.length; m++) {
    const slope = clamp((ms[m] - ms[0]) / (sizes[m] - sizes[0]), 0, least)
    const upTo = slope * sizes[m]
    held = Math.max(held, upTo >= shareMs ? shareMs / slope : sizes[m] + (shareMs - upTo) / least)
  }
  return held
}

/** The milliseconds between the two timestamps at the head of `mapped`, nanoseconds; none where the device wrote neither — a
 *  timestamp left unwritten resolves to zero — or the end reads before the beginning. */
function passMs(mapped: ArrayBuffer) {
  const [begin, end] = new BigUint64Array(mapped)
  return begin > 0n && end >= begin ? Number(end - begin) / 1e6 : undefined
}

/** The chunks a build has in flight at most, sent and not landed, each with a read-back of its own: results came back within three
 *  images on an Apple GPU at 40 images a second (#1598), so four keep a chunk going every image. */
const FLIGHT = 4

/** What a build makes for chunks of at most `most` voxels on `device`: the scene, the chunk's uniform, its points and its values, the
 *  two timestamps of its pass where the device times passes (`stamps`, resolved through `resolved`), the group that binds them to
 *  `program`, the read-backs a chunk's values and timestamps are copied into — one made at once, more as chunks fly (`take`), each
 *  given back once its chunk landed (`idle`) —, and on the CPU a chunk's values all ones; what it made on the device freed by `free`. */
function chunkResources(
  device: GPUDevice,
  program: GPUComputePipeline,
  sceneBytes: number,
  most: number,
) {
  const buffer = (label: string, size: number, usage: number) =>
    device.createBuffer({ label: `distance field ${label}`, size, usage })
  const { STORAGE, UNIFORM, COPY_SRC, COPY_DST, MAP_READ, QUERY_RESOLVE } = GPUBufferUsage
  const scene = buffer('scene', sceneBytes, STORAGE | COPY_DST)
  const params = buffer('chunk', PARAMS_BYTES, UNIFORM | COPY_DST)
  const points = buffer('points', most * ITEM_BYTES, STORAGE | COPY_DST)
  const values = buffer('values', most * VALUE_BYTES, STORAGE | COPY_SRC | COPY_DST)
  const readBack = () => buffer('read-back', STAMP_BYTES + most * VALUE_BYTES, MAP_READ | COPY_DST)
  // Where the device times passes, a chunk's pass carries both its timestamps (`withTimestamps` says why never one alone).
  const stamps = gpuCapsOf(device).timestamp
    ? device.createQuerySet({ label: 'distance field chunk time', type: 'timestamp', count: 2 })
    : undefined
  const resolved = stamps && buffer('chunk time', STAMP_BYTES, QUERY_RESOLVE | COPY_SRC)
  const idle = [readBack()]
  const made = [scene, params, points, values, stamps, resolved, ...idle]
  const group = device.createBindGroup({
    layout: program.getBindGroupLayout(0),
    entries: [params, scene, points, values].map((resource, binding) => ({
      binding,
      resource: { buffer: resource },
    })),
  })
  const take = () => {
    if (idle.length) return idle.pop()!
    const read = readBack()
    made.push(read)
    return read
  }
  return {
    device,
    program,
    group,
    scene,
    params,
    points,
    values,
    stamps,
    resolved,
    idle,
    take,
    unwritten: new Uint32Array(most * 2).fill(0xffffffff),
    free: () => made.forEach((one) => one?.destroy()),
  }
}

type Chunks = ReturnType<typeof chunkResources>
type Land = Parameters<VoxelKernel>[1]

/** A chunk sent and not landed: its first voxel and count, its read-back, the milliseconds the thread spent sending it, its mapping,
 *  which never rejects, and what came of it once it did — none, or the error it met. */
interface Sent {
  readonly first: number
  readonly count: number
  readonly read: GPUBuffer
  readonly sendMs: number
  mapped?: Promise<void>
  came?: { error?: unknown }
}

/** The chunk of `count` voxels from `first` sent: its points written as the plan's worker made them, its values all ones, its pass —
 *  both timestamps on it where the device times passes —, its values copied into a read-back of its own after the timestamps, and that
 *  read-back mapped. */
function sendChunk(chunks: Chunks, job: VoxelJob, first: number, count: number) {
  const began = performance.now()
  const { device, points, params, values, unwritten, stamps, resolved } = chunks
  const read = chunks.take()
  device.queue.writeBuffer(points, 0, job.points, 4 * first, 4 * count)
  device.queue.writeBuffer(params, 0, Uint32Array.of(0, count, 0, 0))
  device.queue.writeBuffer(values, 0, unwritten, 0, count * 2)
  const encoder = device.createCommandEncoder({ label: 'distance field chunk' })
  const pass = encoder.beginComputePass(stamps && withTimestamps({}, stamps, 0))
  pass.setPipeline(chunks.program)
  pass.setBindGroup(0, chunks.group)
  pass.dispatchWorkgroups(ceilDiv(count, WORKGROUP))
  pass.end()
  if (stamps && resolved) {
    encoder.resolveQuerySet(stamps, 0, 2, resolved, 0)
    encoder.copyBufferToBuffer(resolved, 0, read, 0, STAMP_BYTES)
  }
  encoder.copyBufferToBuffer(values, 0, read, STAMP_BYTES, count * VALUE_BYTES)
  device.queue.submit([encoder.finish()])
  const sent: Sent = { first, count, read, sendMs: performance.now() - began }
  sent.mapped = mapped(sent)
  return sent
}

/** `sent`'s read-back mapped, what came of it told on it: never a rejection, so a mapping an abort cuts short is no one's error. */
async function mapped(sent: Sent) {
  try {
    await sent.read.mapAsync(GPUMapMode.READ, 0, STAMP_BYTES + sent.count * VALUE_BYTES)
    sent.came = {}
  } catch (error) {
    sent.came = { error }
  }
}

/** What sizes a build's next chunk: the device's times read (`ChunkTimes`), what a voxel cost the thread on the last chunk landed, and
 *  the largest chunk landed, twice which a chunk is at most: readings that lag never let the chunks run ahead of them. */
interface Sizing {
  readonly times: ChunkTimes
  threadVoxelMs: number
  largest: number
}

/** The next chunk's size: the least a build advances while none landed, nothing read of what a voxel costs; then the least of what the
 *  share holds of the thread, proportional to the voxels, and of the device (`deviceVoxels`), where it timed a chunk. */
function nextChunk({ times, threadVoxelMs, largest }: Sizing, shareMs: number, most: number) {
  if (!largest) return Math.min(most, WORKGROUP * 16)
  const byThread = pacedChunk(largest, shareMs / threadVoxelMs, shareMs, most)
  if (!times.sizes.length || !(shareMs > 0)) return byThread
  return Math.min(byThread, pacedChunk(largest, deviceVoxels(times, shareMs), shareMs, most))
}

/** The oldest chunk of `flight` landed: its timestamps read where the device timed it (`passMs`), its results handed to `land` as they
 *  lie in the mapping — `land` copies what it keeps (`VoxelKernel`) —, its read-back given back, what it took read into `sizing` — the
 *  device's time where it timed the pass, never the time to the results. A mapping that failed is the device's failure, or the abort's. */
function landOldest(
  chunks: Chunks,
  flight: Sent[],
  sizing: Sizing,
  land: Land,
  signal?: AbortSignal,
) {
  const { first, count, read, sendMs, came } = flight.shift()!
  if (came?.error !== undefined) {
    // The signal's abort destroys the buffer under the mapping: that is the abort, not a device failure.
    signal?.throwIfAborted()
    throw came.error
  }
  const began = performance.now()
  const ran = chunks.stamps && passMs(read.getMappedRange(0, STAMP_BYTES))
  land(first, new Uint32Array(read.getMappedRange(STAMP_BYTES, count * VALUE_BYTES)))
  read.unmap()
  chunks.idle.push(read)
  if (ran !== undefined) readChunkTime(sizing.times, count, ran)
  sizing.threadVoxelMs = (sendMs + performance.now() - began) / count
  sizing.largest = Math.max(sizing.largest, count)
}

/** The kernel of `device`: measures a job's voxels and hands the results back in order as `pace` lets it — a chunk sent each image the
 *  page submits while voxels remain, fewer than `FLIGHT` fly and the image's share is known, the oldest landed once its results came,
 *  one an image, so a late result delays only the sizes it reads into. What its chunks took is read from one job to the next (`Sizing`):
 *  the part every chunk pays and the knee are the device's, so the next mesh's first chunk is sized where the last one's came to —
 *  where each began again at 64 workgroups and doubled at most, so a mesh of some 80 000 voxels, the mirror chart's, was over before
 *  its chunks were of the share's size. A session on the world's clock flies one chunk at a time, landed in its image. A
 *  `VoxelKernelRefused` for a scene past one binding of the device; rejects when the device fails, or with the reason of `signal` once
 *  it is aborted: what it made is freed, its mappings in flight let go. */
export function createVoxelKernel(
  device: GPUDevice,
  pace: VoxelPace,
  signal?: AbortSignal,
): VoxelKernel {
  const sizing: Sizing = { times: noChunkTimes(), threadVoxelMs: 0, largest: 0 }
  return async (job: VoxelJob, land) => {
    const sceneBytes = job.words.byteLength
    if (sceneBytes > device.limits.maxStorageBufferBindingSize)
      throw new VoxelKernelRefused(
        `a mesh's distance-field tree takes ${sceneBytes >> 20} MB, past one binding, ${device.limits.maxStorageBufferBindingSize >> 20} MB`,
      )
    const program = await programOf(device)
    const most = Math.min(
      job.count,
      DISTANCE_FIELD_KERNEL_BATCH,
      Math.floor(device.limits.maxStorageBufferBindingSize / ITEM_BYTES),
    )
    const chunks = chunkResources(device, program, sceneBytes, most)
    try {
      device.queue.writeBuffer(chunks.scene, 0, job.words)
      const flight: Sent[] = []
      const depth = pace.shareMs() === Infinity ? 1 : FLIGHT
      for (let first = 0; first < job.count || flight.length;) {
        await pace.turn(signal)
        if (flight[0]?.came) landOldest(chunks, flight, sizing, land, signal)
        const share = pace.shareMs()
        if (first === job.count || flight.length === depth || share === undefined) continue
        const size = first || sizing.largest ? nextChunk(sizing, share, most) : WORKGROUP * 64
        const count = Math.min(size, job.count - first)
        flight.push(sendChunk(chunks, job, first, count))
        first += count
        if (depth > 1) continue
        await flight[0].mapped
        landOldest(chunks, flight, sizing, land, signal)
      }
    } finally {
      chunks.free()
    }
  }
}
