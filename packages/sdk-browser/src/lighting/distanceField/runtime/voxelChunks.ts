import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import type {
  VoxelJob,
  VoxelKernel,
} from '../../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import { DISTANCE_FIELD_KERNEL_WORKGROUP } from '../../../../../sdk-core/src/lighting/distanceFieldKernel.ts'
import { withTimestamps } from '../../../diagnostic/time/gpu/encoder.ts'
import { gpuCapsOf } from '../../../gpu/core/gpuCaps.ts'
import { readbackFlying } from '../../../gpu/core/readbackLandings.ts'

/**
 * A RUN-TIME FIELD KERNEL'S CHUNKS (`voxelKernel.ts`): what a build makes on the device for them, how one is sent and landed, and how the
 * next one is sized from what the last ones took.
 */

const WORKGROUP = DISTANCE_FIELD_KERNEL_WORKGROUP
/** A voxel's point, four floats, and its value, two words. */
export const ITEM_BYTES = 16
const VALUE_BYTES = 8
/** The uniform a chunk's first invocation and count go through, padded to a `vec4`. */
const PARAMS_BYTES = 16
/** The two timestamps of a chunk's pass, nanoseconds: the head of its read-back, its values after them. */
const STAMP_BYTES = 16
/** A chunk's pass, labelled as its encoder is: the label the pass-site scan reads (`passSites.fixture.ts`), its two timestamps added
 *  where the device times passes (`sendChunk`). */
const CHUNK_PASS: GPUComputePassDescriptor = { label: 'distance field chunk' }

/** @internal The next chunk's size, in invocations, after one of `count`, from the voxels `held` the share of one of the two a chunk
 *  holds (the device, the thread) holds — none for a share of none —: twice the count at most — a cost read low, by a clock's quantum (a
 *  tenth of a millisecond for both clocks in the lead's browser) or a reading's scatter, grows a chunk twofold at most —, whole workgroups, from
 *  sixteen of them — the least a build advances, whatever a voxel costs — to `most`; `most` whatever it costs where the share is
 *  unbounded (`imageShareMs`). Read by name by `voxelKernel.test.ts`. */
export function pacedChunk(count: number, held: number, shareMs: number, most: number) {
  if (shareMs === Infinity) return most
  const asked = shareMs > 0 ? Math.min(held, 2 * count) : 0
  return clamp(Math.floor(asked / WORKGROUP) * WORKGROUP, WORKGROUP * 16, most)
}

/** The most sizes a build keeps the device's time of: its smallest and the largest others. */
const KEPT_SIZES = 8

/** What a kernel read of the device's time for its chunks (`Sizing.times`): the sizes read, ascending, `KEPT_SIZES` at most — the
 *  smallest kept, the one after it let go —, the least time read at each, ms, and the least a voxel any chunk took (`readChunkTime`). */
export interface ChunkTimes {
  readonly sizes: number[]
  readonly ms: number[]
  least: number
}

/** No time read yet: a kernel's start (`createVoxelKernel`). */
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
 * @internal The voxels the device's share `shareMs` holds in a chunk past the part every chunk pays whatever its size (1.5 ms on the
 * lead's laptop GPU, `createVoxelKernel`), from its times read. A pass's time rises with its voxels ever faster — slowly while the device runs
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

/** What the kernel makes for chunks of at most `most` voxels over a scene of `sceneBytes` at most on `device`, both told: the scene, the
 *  chunk's uniform, its points and its values, the two timestamps of its pass where the device times passes (`stamps`, resolved through
 *  `resolved`), the group that binds them to `program`, the read-backs a chunk's values and timestamps are copied into — one made at
 *  once, more as chunks fly (`take`), each given back once its chunk landed (`idle`) —, and on the CPU a chunk's values all ones; what it
 *  made on the device freed by `free`. The builds that follow one another use them while they hold them (`createVoxelKernel`). */
export function chunkResources(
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
    sceneBytes,
    most,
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

export type Chunks = ReturnType<typeof chunkResources>
type Land = Parameters<VoxelKernel>[1]

/** A chunk sent and not landed: the resources it went through, its first voxel and count, where its job's results land, its read-back,
 *  the milliseconds the thread spent sending it, its mapping, which never rejects, and what came of it once it did — none, or the error
 *  it met. */
export interface Sent {
  readonly chunks: Chunks
  readonly first: number
  readonly count: number
  readonly land: Land
  readonly read: GPUBuffer
  readonly sendMs: number
  mapped?: Promise<void>
  came?: { error?: unknown }
}

/** The chunk of `count` voxels from `first` of `job` sent through `chunks`, its results going to `land`: its points written as the plan's
 *  worker made them, its values all ones, its pass — both timestamps on it where the device times passes —, its values copied into a
 *  read-back of its own after the timestamps, and that read-back mapped. */
export function sendChunk(chunks: Chunks, job: VoxelJob, first: number, count: number, land: Land) {
  const began = performance.now()
  const { device, points, params, values, unwritten, stamps, resolved } = chunks
  const read = chunks.take()
  device.queue.writeBuffer(points, 0, job.points, 4 * first, 4 * count)
  device.queue.writeBuffer(params, 0, Uint32Array.of(0, count, 0, 0))
  device.queue.writeBuffer(values, 0, unwritten, 0, count * 2)
  const encoder = device.createCommandEncoder({ label: 'distance field chunk' })
  const pass = encoder.beginComputePass(stamps ? withTimestamps(CHUNK_PASS, stamps, 0) : CHUNK_PASS)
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
  const sent: Sent = { chunks, first, count, land, read, sendMs: performance.now() - began }
  sent.mapped = mapped(sent)
  // Counted on the session till it lands: a reference capture's frames wait for it (`readbacksLanded`).
  readbackFlying(device, sent.mapped)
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
export interface Sizing {
  readonly times: ChunkTimes
  threadVoxelMs: number
  largest: number
}

/** The next chunk's size: the least a build advances while none landed, nothing read of what a voxel costs; then the least of what the
 *  share holds of the thread, proportional to the voxels, and of the device (`deviceVoxels`), where it timed a chunk. */
export function nextChunk(
  { times, threadVoxelMs, largest }: Sizing,
  shareMs: number,
  most: number,
) {
  if (!largest) return Math.min(most, WORKGROUP * 16)
  const byThread = pacedChunk(largest, shareMs / threadVoxelMs, shareMs, most)
  if (!times.sizes.length || !(shareMs > 0)) return byThread
  return Math.min(byThread, pacedChunk(largest, deviceVoxels(times, shareMs), shareMs, most))
}

/** The oldest chunk of `flight` landed: its timestamps read where the device timed it (`passMs`), its results handed to its job's `land`
 *  as they lie in the mapping — `land` copies what it keeps (`VoxelKernel`) —, its read-back given back, what it took read into `sizing`
 *  — the device's time where it timed the pass, never the time to the results. A mapping that failed is the device's failure, or the
 *  abort's. */
export function landOldest(flight: Sent[], sizing: Sizing, signal?: AbortSignal) {
  const { chunks, first, count, land, read, sendMs, came } = flight.shift()!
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
