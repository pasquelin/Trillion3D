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

/** A job in the line: its voxels, where they land, the most a chunk of it holds, its voxels sent, whether its scene was written, and how
 *  its measure fails. */
interface Asked {
  readonly job: VoxelJob
  readonly land: Parameters<VoxelKernel>[1]
  readonly most: number
  sent: number
  started: boolean
  readonly fail: (error: unknown) => void
}

const unsent = (asked: Asked) => asked.sent < asked.job.count

/** What a wait raced against the oldest chunk's results answers once a job was asked first. */
const arrived = () => true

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

/**
 * The line of `device`'s kernel, its pipeline `programOf` gives: `measure` puts a job in line, held once its voxels landed, in order, as
 * `pace` lets them — a chunk sent each image the page submits while voxels remain, fewer than `FLIGHT` fly and the image's share is known,
 * the oldest landed once its results came, one an image, so a late result delays only the sizes it reads into; while the pace is the
 * load's (`VoxelPace.loading`), a chunk sent at once where one may go, else once the oldest's results came, each landed as it comes —;
 * `sizing` reads what each chunk took, from one job to the next. A job's resources are the last one's where they hold it, else made anew
 * once none of the last one's chunks flies, and freed once the line is empty. A session on the world's clock flies one chunk at a time,
 * landed in its image.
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
  const jobs: Asked[] = []
  const sending = sharedWait()
  const arriving = sharedWait()
  let running = false
  const run = async () => {
    running = true
    const flight: Sent[] = []
    let chunks: Chunks | undefined
    try {
      const program = await programOf(device)
      const depth = pace.shareMs() === Infinity ? 1 : FLIGHT
      // `asked`'s resources, its scene written: every voxel of the jobs before it is sent, so the queue runs theirs first.
      const start = (asked: Asked) => {
        if (asked.started) return chunks
        const sceneBytes = asked.job.words.byteLength
        if (!chunks || chunks.sceneBytes < sceneBytes || chunks.most < asked.most) {
          if (flight.length) return undefined
          const [bytes, most] = [
            Math.max(chunks?.sceneBytes ?? 0, sceneBytes),
            Math.max(chunks?.most ?? 0, asked.most),
          ]
          chunks?.free()
          chunks = chunkResources(device, program, bytes, most)
        }
        device.queue.writeBuffer(chunks.scene, 0, asked.job.words)
        asked.started = true
        return chunks
      }
      while (jobs.length) {
        const head = jobs.find(unsent)
        const started = head && start(head)
        // The load's pace waits for no image: on at once where a chunk may fly — its resources held, room in flight, a share known —,
        // else once the oldest's results came, or, every voxel asked being sent, once a job is asked (`arriving`): the line of builds
        // asks the next one as the last one is sent, and it goes while chunks fly, where it waited for the oldest's round trip. Either
        // way the oldest lands here if its results came, one a pass, the passes waiting for nothing while results are there.
        if (!pace.loading()) await pace.turn(signal)
        else if (started && flight.length < depth && pace.shareMs() !== undefined)
          signal?.throwIfAborted()
        else if (head) await cameOf(flight[0], signal)
        // A job asked once the first image is shown waits for an image's turn, as every chunk then does.
        else if (
          (await Promise.race([cameOf(flight[0], signal), arriving.wait().then(arrived)])) &&
          !pace.loading()
        )
          continue
        if (flight[0]?.came) landOldest(flight, sizing, signal)
        const share = pace.shareMs()
        const asked = jobs.find(unsent)
        if (!asked || flight.length === depth || share === undefined) continue
        const held = start(asked)
        if (!held) continue
        const size =
          asked.sent || sizing.largest ? nextChunk(sizing, share, asked.most) : WORKGROUP * 64
        const count = Math.min(size, asked.job.count - asked.sent)
        flight.push(sendChunk(held, asked.job, asked.sent, count, asked.land))
        asked.sent += count
        if (!jobs.some(unsent)) sending.tell()
        if (depth > 1) continue
        await flight[0].mapped
        landOldest(flight, sizing, signal)
      }
    } catch (error) {
      for (const asked of jobs.splice(0)) asked.fail(error)
    } finally {
      chunks?.free()
      running = false
      sending.tell()
    }
  }
  const measure: VoxelKernel = (job, land) =>
    new Promise<void>((done, fail) => {
      const limit = device.limits.maxStorageBufferBindingSize
      const sceneBytes = job.words.byteLength
      if (sceneBytes > limit)
        throw new VoxelKernelRefused(
          `a mesh's distance-field tree takes ${sceneBytes >> 20} MB, past one binding, ${limit >> 20} MB`,
        )
      if (!job.count) return done()
      let voxels = 0
      jobs.push({
        job,
        most: Math.min(job.count, DISTANCE_FIELD_KERNEL_BATCH, Math.floor(limit / ITEM_BYTES)),
        sent: 0,
        started: false,
        fail,
        land(first, results) {
          land(first, results)
          voxels += results.length / 2
          if (voxels < job.count) return
          // Its last chunk: the line's oldest job, chunks landing in order.
          jobs.shift()
          done()
        },
      })
      if (!running) void run()
      else arriving.tell()
    })
  return { measure, sent: () => (jobs.some(unsent) ? sending.wait() : AT_ONCE) }
}
