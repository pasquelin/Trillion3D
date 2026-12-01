import {
  VoxelKernelRefused,
  type VoxelJob,
  type VoxelKernel,
} from '../../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import {
  DISTANCE_FIELD_KERNEL_BATCH,
  DISTANCE_FIELD_KERNEL_WORKGROUP,
} from '../../../../../sdk-core/src/lighting/distanceFieldKernel.ts'
import {
  chunkResources,
  ITEM_BYTES,
  landOldest,
  nextChunk,
  sendChunk,
  type Chunks,
  type Sent,
  type Sizing,
} from './voxelChunks.ts'
import type { VoxelPace } from './voxelKernel.ts'

/**
 * THE LINE OF A RUN-TIME FIELD KERNEL'S JOBS (`voxelKernel.ts`): the jobs asked go through one line of chunks, in order. Once every voxel
 * of a job is sent, the next job asked sends its first chunk at the next image, while the last one's chunks land; the resources hold one
 * job after another while they hold them. Where each job waited for its last chunks to land and made its resources again, a build ended in
 * one to three images sending nothing — on the mirror chart, as many as it sent (a mesh of some 80 000 voxels, a few chunks).
 *
 * One line, two paces (`VoxelPace`): once the session's first image is shown, a chunk goes at an image's turn and one lands an image, so
 * a mesh joining a running world costs no image more than its share; before it, no image is watched and the device sets the pace — a
 * chunk goes as soon as one may fly, and the line waits only for the oldest chunk's results once none may, each landed as it comes.
 * Paced by the images then, a chart's builds waited for the refresh to be measured and took 1.2 to 1.8 s of images for some 30 ms of
 * the device's work, and its first image was shown without them (#1599).
 */

/** The chunks the line has in flight at most, sent and not landed, each with a read-back of its own: results came back within three
 *  images on the lead's laptop GPU at 40 images a second (#1598), so four keep a chunk going every image. */
const FLIGHT = 4

const WORKGROUP = DISTANCE_FIELD_KERNEL_WORKGROUP

/** What a kernel tells the line of builds that asks it (`runtimeFields.ts`): `sent()` is held once every voxel of the jobs asked so far
 *  is sent — a job asked then sends its first chunk at the next image, while their last chunks land. */
export interface KernelLine {
  sent(): Promise<void>
}

/** A promise held at once: shared, none is made for each ask. */
export const AT_ONCE: Promise<void> = Promise.resolve()

/** One wait shared by all who ask (`wait`), made at the first ask after it was last told (`tell`). */
export function sharedWait() {
  let held: { told: Promise<void>; tell: () => void } | undefined
  return {
    wait() {
      if (!held) {
        let tell!: () => void
        const told = new Promise<void>((done) => (tell = done))
        held = { told, tell }
      }
      return held.told
    },
    tell() {
      held?.tell()
      held = undefined
    },
  }
}

/** A job in the line: its voxels, where they land, the most a chunk of it holds, its voxels sent and those it sends — all, or those sent
 *  once it is withdrawn (`VoxelJob.signal`) —, whether its scene was written, and how its measure fails. */
interface Asked {
  readonly job: VoxelJob
  readonly land: Parameters<VoxelKernel>[1]
  readonly most: number
  sent: number
  until: number
  started: boolean
  readonly fail: (error: unknown) => void
}

const unsent = (asked: Asked) => asked.sent < asked.until

/** `job` put in `line`, its voxels landing in `land`, held (`done`) once those it sends landed: all, or once it is withdrawn
 *  (`VoxelJob.signal`), those sent then — at once where none flies —, out of the line. */
function lineUp(
  line: Line,
  job: VoxelJob,
  land: Asked['land'],
  done: () => void,
  fail: Asked['fail'],
) {
  const { jobs, device } = line
  let voxels = 0
  const most = Math.min(
    job.count,
    DISTANCE_FIELD_KERNEL_BATCH,
    Math.floor(device.limits.maxStorageBufferBindingSize / ITEM_BYTES),
  )
  const leave = () => job.signal?.removeEventListener('abort', withdraw)
  // Once out of the line, by its end or a failure of the line, it hears no withdrawal.
  const end = () => (jobs.splice(jobs.indexOf(asked), 1), leave(), done())
  const withdraw = () => {
    asked.until = asked.sent
    if (voxels >= asked.until) end()
    if (!jobs.some(unsent)) line.sending.tell()
  }
  const asked: Asked = {
    ...{ job, most, sent: 0, until: job.count, started: false },
    fail: (error) => (leave(), fail(error)),
    land(first, results) {
      land(first, results)
      voxels += results.length / 2
      // Its last chunk: the line's oldest job, chunks landing in order.
      if (voxels >= asked.until) end()
    },
  }
  jobs.push(asked)
  job.signal?.addEventListener('abort', withdraw, { once: true })
}

/** Held once the results of `sent` came, rejected with `signal`'s reason once that aborts: what the line waits for at the load's pace
 *  when no chunk may go. */
function cameOf({ mapped }: Sent, signal?: AbortSignal) {
  signal?.throwIfAborted()
  if (!signal) return mapped
  return new Promise<void>((resolve, reject) => {
    const abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    void mapped!.then(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    })
  })
}

/** A line of jobs, made once by `createVoxelLine`: what it was handed, its jobs in order, the waits of those it tells, and whether a run
 *  of it goes. */
interface Line {
  readonly device: GPUDevice
  readonly programOf: (device: GPUDevice) => Promise<GPUComputePipeline>
  readonly pace: VoxelPace
  readonly sizing: Sizing
  readonly signal: AbortSignal | undefined
  readonly jobs: Asked[]
  readonly sending: ReturnType<typeof sharedWait>
  readonly arriving: ReturnType<typeof sharedWait>
  running: boolean
}

/** One run of a line, made once each time it starts: its pipeline, the chunks it has in flight at most, those in flight and the
 *  resources they are sent from. */
interface Run {
  readonly program: GPUComputePipeline
  readonly depth: number
  readonly flight: Sent[]
  chunks: Chunks | undefined
}

/** `asked`'s resources, its scene written: every voxel of the jobs before it is sent, so the queue runs theirs first. None where they
 *  must be made anew while a chunk of the last one's flies. */
function startJob(device: GPUDevice, run: Run, asked: Asked) {
  if (asked.started) return run.chunks
  const { chunks } = run
  const sceneBytes = asked.job.words.byteLength
  if (!chunks || chunks.sceneBytes < sceneBytes || chunks.most < asked.most) {
    if (run.flight.length) return undefined
    const [bytes, most] = [
      Math.max(chunks?.sceneBytes ?? 0, sceneBytes),
      Math.max(chunks?.most ?? 0, asked.most),
    ]
    chunks?.free()
    run.chunks = chunkResources(device, run.program, bytes, most)
  }
  device.queue.writeBuffer(run.chunks!.scene, 0, asked.job.words)
  asked.started = true
  return run.chunks
}

/**
 * What a pass of the line waits for, `null` where it goes at once. The load's pace (`loading`) waits for no image: on at once where a
 * chunk may fly — its resources held (`started`), room in flight, a share known —, else once the oldest's results came, or, every voxel
 * asked being sent (no `head`), once a job is asked (`arriving`): the line of builds asks the next one as the last one is sent, and it
 * goes while chunks fly, where it waited for the oldest's round trip. Either way the oldest lands after it if its results came, one a
 * pass, the passes waiting for nothing while results are there.
 */
function waitOf(line: Line, run: Run, loading: boolean, head: Asked | undefined, started: unknown) {
  const { pace, signal } = line
  if (!loading) return pace.turn(signal)
  if (started && run.flight.length < run.depth && pace.shareMs() !== undefined) {
    signal?.throwIfAborted()
    return null
  }
  return head
    ? cameOf(run.flight[0], signal)
    : Promise.race([cameOf(run.flight[0], signal), line.arriving.wait()])
}

/** Sends `asked`'s next chunk, of a size `sizing` reads from `share`; false where its resources cannot be held yet. */
function sendNext(line: Line, run: Run, asked: Asked, share: number) {
  const held = startJob(line.device, run, asked)
  if (!held) return false
  const size =
    asked.sent || line.sizing.largest ? nextChunk(line.sizing, share, asked.most) : WORKGROUP * 64
  const count = Math.min(size, asked.job.count - asked.sent)
  run.flight.push(sendChunk(held, asked.job, asked.sent, count, asked.land))
  asked.sent += count
  return true
}

/** Runs `line` while it holds jobs (`createVoxelLine`); every job in line rejects where it fails, what it made freed. */
async function runLine(line: Line) {
  const { device, pace, sizing, signal, jobs } = line
  line.running = true
  let run: Run | undefined
  try {
    const program = await line.programOf(device)
    run = {
      program,
      depth: pace.shareMs() === Infinity ? 1 : FLIGHT,
      flight: [],
      chunks: undefined,
    }
    const { flight, depth } = run
    while (jobs.length) {
      const head = jobs.find(unsent)
      const started = head && startJob(device, run, head)
      const loading = pace.loading()
      const wait = waitOf(line, run, loading, head, started)
      if (wait !== null) {
        await wait
        // The first image shown during the wait, whatever ended it: every chunk now waits for an image's turn.
        if (loading && !pace.loading()) continue
      }
      if (flight[0]?.came) landOldest(flight, sizing, signal)
      const share = pace.shareMs()
      const asked = jobs.find(unsent)
      if (!asked || flight.length === depth || share === undefined) continue
      if (!sendNext(line, run, asked, share)) continue
      if (!jobs.some(unsent)) line.sending.tell()
      if (depth > 1) continue
      await flight[0].mapped
      landOldest(flight, sizing, signal)
    }
  } catch (error) {
    for (const asked of jobs.splice(0)) asked.fail(error)
  } finally {
    run?.chunks?.free()
    line.running = false
    line.sending.tell()
  }
}

/**
 * The line of `device`'s kernel, its pipeline `programOf` gives: `measure` puts a job in line, held once its voxels landed, in order, as
 * `pace` lets them — a chunk sent each image the page submits while voxels remain, fewer than `FLIGHT` fly and the image's share is known,
 * the oldest landed once its results came, one an image, so a late result delays only the sizes it reads into; while the pace is the
 * load's (`VoxelPace.loading`), a chunk sent at once where one may go, else once the oldest's results came, each landed as it comes —;
 * `sizing` reads what each chunk took, from one job to the next. A job's resources are the last one's where they hold it, else made anew
 * once none of the last one's chunks flies, and freed once the line is empty. A session on the world's clock flies one chunk at a time,
 * landed in its image. A job withdrawn (`VoxelJob.signal`) sends no chunk more, held once those sent landed.
 * A `VoxelKernelRefused` for a scene past one binding of the device; every job in line rejects when the device fails, or with the reason
 * of `signal` once it is aborted: what the line made is freed, its mappings in flight let go.
 */
export function createVoxelLine(
  device: GPUDevice,
  programOf: (device: GPUDevice) => Promise<GPUComputePipeline>,
  pace: VoxelPace,
  sizing: Sizing,
  signal?: AbortSignal,
) {
  const line: Line = {
    device,
    programOf,
    pace,
    sizing,
    signal,
    jobs: [],
    sending: sharedWait(),
    arriving: sharedWait(),
    running: false,
  }
  const { jobs } = line
  const measure: VoxelKernel = (job, land) =>
    new Promise<void>((done, fail) => {
      const limit = device.limits.maxStorageBufferBindingSize
      const sceneBytes = job.words.byteLength
      if (sceneBytes > limit)
        throw new VoxelKernelRefused(
          `a mesh's distance-field tree takes ${sceneBytes >> 20} MB, past one binding, ${limit >> 20} MB`,
        )
      if (!job.count || job.signal?.aborted) return done()
      lineUp(line, job, land, done, fail)
      if (!line.running) void runLine(line)
      else line.arriving.tell()
    })
  return { measure, sent: () => (jobs.some(unsent) ? line.sending.wait() : AT_ONCE) }
}
