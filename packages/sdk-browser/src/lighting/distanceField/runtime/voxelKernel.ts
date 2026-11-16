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
 * scene is uploaded once; its voxels go in chunks, one an image the page draws (`VoxelPace.turn`), each after that image's own work on the
 * device ended, the first small, each next sized to the share of an image it is given (`VoxelPace.shareMs`, `pacedChunk`) from what the
 * last one took of each of the two a chunk holds: the device, and the page's thread, which makes the chunk's points and takes its results
 * (`job.fill`, `land`). The page draws on both, and a build takes no more of an image than that share of either, spread over as many
 * images as it needs.
 *
 * The device's part is its pass's own time where the device times passes (`timestamp-query`): both timestamps on the pass, resolved and
 * read back at the head of the chunk's results, in one mapping. Never the time from the submission to the results, which holds the
 * read-back's latency, 8 to 30 ms whatever the chunk: sized from it to a share of a millisecond, every chunk fell to the least, a thousand
 * voxels an image, and a chart of seven boxes had its fields in after 34 s (#1598). Where the device times nothing, or wrote neither
 * timestamp, nothing the page can read tells the device's part from that latency: a difference of two arrivals — two chunks' slope, the
 * image's work done to the chunk's — holds the difference of two latencies, of either sign, and reads a chunk of a slow device as nothing
 * when the thread was busy past both. The time to the results then stands, never under the device's own: a device is held to its share,
 * at the least chunk. The thread's part is the time the thread spends on the chunk, read on it, no latency in it.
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
 *  milliseconds of the device, and of the page's thread, a chunk may take of that image. */
export interface VoxelPace {
  turn(signal?: AbortSignal): Promise<void>
  shareMs(): number
}

/** What `asked` answers while a build waits for its turn: shared, no promise is made for it. */
const WAITING: Promise<void> = Promise.resolve()

/** The pace of the page's images: `submitted()`, which the frame calls once an image's encoder went, lets the chunk waiting go; a
 *  chunk takes `shareMs()` of an image; `asked()` is held once a build waits for its turn — at once while one does —, one wait
 *  shared by all who ask, told by the next `turn`. Nothing is made by `submitted`, called every image. */
export function createImagePace(shareMs: () => number) {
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
 *  120 —, the frame's own budget the build spends and no number of its own; none while the refresh is not measured (the least chunk
 *  then). A session whose image clock is the world's (`standing`: a fixed time step, a reference; `EngineContext.worldImageClock`) has
 *  no clock decide its chunks, neither the refresh nor the time a chunk took: its share stands unbounded, every chunk after the first
 *  the most a batch holds (`pacedChunk`), so two runs of one sequence of images build a field in the same images, as its frame budget
 *  stands (`sessionFrameBudget`, #1598). */
export const imageShareMs = (
  refreshMs: number | null,
  headroomPercent: number,
  standing: boolean,
) => (standing ? Infinity : ((refreshMs ?? 0) * headroomPercent) / 100)

/** @internal The next chunk's size, in invocations, from the `count` the last held and the `took` milliseconds it took of one of the
 *  two a chunk holds (the device, the thread): what that count would hold in `shareMs`, twice the count at most — a reading under its
 *  clock's quantum (a tenth of a millisecond for both clocks in Chrome, coarser elsewhere) may be none, and a chunk sized from it then
 *  takes twice what the last took, never more —, whole workgroups, from sixteen of them to `most`; `most` whatever it took where the
 *  share is unbounded (`imageShareMs`). Read by name by `voxelKernel.test.ts`. */
export function pacedChunk(count: number, took: number, shareMs: number, most: number) {
  if (shareMs === Infinity) return most
  const held = shareMs > 0 ? (count * shareMs) / took : 0
  return clamp(Math.floor(Math.min(held, 2 * count) / WORKGROUP) * WORKGROUP, WORKGROUP * 16, most)
}

/** The milliseconds between the two timestamps at the head of `mapped`, nanoseconds; none where the device wrote neither — a
 *  timestamp left unwritten resolves to zero — or the end reads before the beginning. */
function passMs(mapped: ArrayBuffer) {
  const [begin, end] = new BigUint64Array(mapped)
  return begin > 0n && end >= begin ? Number(end - begin) / 1e6 : undefined
}

/** What a build makes for chunks of at most `most` voxels on `device`: the scene, the chunk's uniform, its points, its values and its
 *  read-back — whose head holds the two timestamps of its pass where the device times passes (`stamps`, resolved through
 *  `resolved`) —, the group that binds them to `program`, and on the CPU the points of a chunk and its values all ones; what it made on
 *  the device freed by `free`. */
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
  const read = buffer('read-back', STAMP_BYTES + most * VALUE_BYTES, MAP_READ | COPY_DST)
  // Where the device times passes, a chunk's pass carries both its timestamps (`withTimestamps` says why never one alone).
  const stamps = gpuCapsOf(device).timestamp
    ? device.createQuerySet({ label: 'distance field chunk time', type: 'timestamp', count: 2 })
    : undefined
  const resolved = stamps && buffer('chunk time', STAMP_BYTES, QUERY_RESOLVE | COPY_SRC)
  const made = [scene, params, points, values, read, stamps, resolved]
  const group = device.createBindGroup({
    layout: program.getBindGroupLayout(0),
    entries: [params, scene, points, values].map((resource, binding) => ({
      binding,
      resource: { buffer: resource },
    })),
  })
  return {
    device,
    program,
    group,
    scene,
    params,
    points,
    values,
    read,
    stamps,
    resolved,
    items: new Float32Array(most * 4),
    unwritten: new Uint32Array(most * 2).fill(0xffffffff),
    free: () => made.forEach((one) => one?.destroy()),
  }
}

type Chunks = ReturnType<typeof chunkResources>

/** The chunk of `count` voxels from `first` sent: its points made and written, its values all ones, its pass — both timestamps on it
 *  where the device times passes —, and its values copied into the read-back after the timestamps. The clock as it was submitted. */
function sendChunk(chunks: Chunks, job: VoxelJob, first: number, count: number) {
  const { device, items, points, params, values, unwritten, stamps, resolved, read } = chunks
  job.fill(first, count, items)
  device.queue.writeBuffer(points, 0, items, 0, count * 4)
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
  const sent = performance.now()
  device.queue.submit([encoder.finish()])
  return sent
}

/** The results of the chunk of `count` voxels last sent, read back, the milliseconds its pass ran where the device timed it
 *  (`passMs`), and the clock as they came. */
async function readChunk({ read, stamps }: Chunks, count: number, signal?: AbortSignal) {
  try {
    await read.mapAsync(GPUMapMode.READ, 0, STAMP_BYTES + count * VALUE_BYTES)
  } catch (error) {
    // The signal's abort destroys the buffer under the mapping: that is the abort, not a device failure.
    signal?.throwIfAborted()
    throw error
  }
  const came = performance.now()
  const ran = stamps && passMs(read.getMappedRange(0, STAMP_BYTES))
  const results = new Uint32Array(read.getMappedRange(STAMP_BYTES, count * VALUE_BYTES).slice(0))
  read.unmap()
  return { came, ran, results }
}

/** The kernel of `device`: measures a job's voxels and hands the results back in order, a chunk an image as `pace` lets it. A
 *  `VoxelKernelRefused` for a scene past one binding of the device; rejects when the device fails, or with the reason of `signal` once
 *  it is aborted. */
export function createVoxelKernel(
  device: GPUDevice,
  pace: VoxelPace,
  signal?: AbortSignal,
): VoxelKernel {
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
      let chunk = Math.min(most, WORKGROUP * 64)
      for (let first = 0; first < job.count;) {
        await pace.turn(signal)
        // The image's own work ends first: the chunk runs in what the image left free, and its time to its results is its own.
        await device.queue.onSubmittedWorkDone()
        signal?.throwIfAborted()
        const count = Math.min(chunk, job.count - first)
        const began = performance.now()
        const sent = sendChunk(chunks, job, first, count)
        const { came, ran, results } = await readChunk(chunks, count, signal)
        land(first, results)
        // The thread's part: the chunk's points made and sent, its results taken.
        const threadMs = sent - began + performance.now() - came
        const share = pace.shareMs()
        chunk = Math.min(
          pacedChunk(count, ran ?? came - sent, share, most),
          pacedChunk(count, threadMs, share, most),
        )
        first += count
      }
    } finally {
      chunks.free()
    }
  }
}
