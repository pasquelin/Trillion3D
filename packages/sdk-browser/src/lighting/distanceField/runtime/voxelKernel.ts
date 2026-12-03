import type { VoxelKernel } from '../../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import { DISTANCE_FIELD_KERNEL_WGSL } from '../../../../../sdk-core/src/lighting/distanceFieldKernel.ts'
import { checkShaderModule } from '../../../gpu/core/shaderModule.ts'
import { buildComputePipeline } from '../../deferred/fullscreen.ts'
import { FALLBACK_REFRESH_MS } from '../../../frame/scale/scaleTargets.ts'
import { noChunkTimes, type Sizing } from './voxelChunks.ts'
import { AT_ONCE, createVoxelLine, sharedWait, type KernelLine } from './voxelLine.ts'

/**
 * THE COMPILER'S DISTANCE-FIELD KERNEL ON THE PAGE'S DEVICE (`asset-compiler-rust/src/distance_field/gpu.rs`, whose batches this follows):
 * the program is the compiler's own text (`distanceFieldKernel.ts`), one voxel an invocation, its value written at its own rank. A job's
 * scene is uploaded once; its voxels go in chunks, one sent each image the page submits (`VoxelPace.turn`) — never waiting for the last
 * one's results, which come back one to three images later: some fly, landed in order as they come, one an image (`voxelLine.ts`
 * `FLIGHT`), the next job's first chunk going the image after the last one's last —, the
 * first small, each next sized to the share of an image it is given (`VoxelPace.shareMs`, `pacedChunk`) of each of the two a chunk
 * holds: the device, and the page's thread, which writes the chunk's points as the plan's worker made them (`VoxelJob.points`) and
 * hands its results on as they lie in the mapping (`land`), read where the field is assembled, off the thread — where it made the
 * points and read the results, 0.1 µs a voxel, some 8 000 voxels a chunk at 120 Hz. The page draws on both, and a build takes no more
 * of an image than that share of either — one chunk sent and one landed an image at most —, spread over as many images as it needs.
 * Where each chunk waited for the image's work done and then its results, it went one image in three. Before the session's first image
 * no image is watched, and the same line goes at the load's pace (`VoxelPace.loading`): a chunk sent as soon as one may fly, each
 * result landed as it comes, each chunk within the frame the load takes.
 *
 * The thread's part is proportional to the voxels and read on the thread, no latency in it. The device's is not: a pass lasts at least as
 * long as its slowest invocation, and an invocation in the band casts its 98 rays one after the other (`field`), so a chunk pays some
 * milliseconds whatever its size — 1.5 ms on the lead's laptop GPU from 512 voxels to 4096, 0.05 µs a voxel past that (#1598). That part, paid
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

const LABEL = 'distance field kernel'

/** The kernel's pipeline on `device`, asked at once — the one a session before it compiled on the device found made
 *  (`buildComputePipeline`) —, its module's compilation checked beside it: an error carries the kernel's name (`checkShaderModule`). */
async function pipelineOf(device: GPUDevice) {
  const module = device.createShaderModule({ label: LABEL, code: DISTANCE_FIELD_KERNEL_WGSL })
  const asked = buildComputePipeline(device, {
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
/** The devices whose pipeline landed, made or refused. */
const landed = new WeakSet<GPUDevice>()

/** The kernel's pipeline on `device`, asked the first time: ahead, with what no frame waits for where meshes made at run time get
 *  fields (`startVoxelKernel`), else by the first build. A refusal asked ahead is no unhandled rejection: each build that awaits it
 *  says it (`runtimeFields.ts`). */
function programOf(device: GPUDevice) {
  let pipeline = pipelines.get(device)
  if (!pipeline) {
    pipelines.set(device, (pipeline = pipelineOf(device)))
    const done = () => void landed.add(device)
    pipeline.then(done, done)
  }
  return pipeline
}

/** A kernel's program as its builds read it: `ready()` once a build goes to the device without waiting — its pipeline landed, made or
 *  refused, or the session's images are the world's clock, whose builds wait for it so as to land in the same images run after run —;
 *  `program` held once it landed, never rejecting, holding nothing. While it is not ready, the workers measure builds whole
 *  (`runtimeFields.ts`). */
export interface KernelProgram {
  ready(): boolean
  readonly program: Promise<void>
}

/** The kernel's pipeline on `device` asked ahead, no frame waiting for it: the first build finds it made
 *  (`../frame.ts` `startDistanceFieldPrograms`). */
export const startVoxelKernel = (device: GPUDevice) => void programOf(device)

/** When a chunk of a build goes and what it may take: `turn` resolves once the page's next image is submitted — one waiter at a
 *  time, as a kernel's chunks go through one line (`createVoxelLine`); it rejects with `signal`'s reason once that aborts —, and `shareMs` is the
 *  milliseconds of the device, and of the page's thread, a chunk may take of that image, none known while the refresh is not
 *  measured (`imageShareMs`): no chunk goes then. While `loading` — the session's first image not shown yet, no cadence watched —, no
 *  image paces the chunks: they go as the device lands them, each within the load's share (`imageShareMs`), and no turn is taken. */
export interface VoxelPace {
  turn(signal?: AbortSignal): Promise<void>
  shareMs(): number | undefined
  loading(): boolean
}

/** No load: every chunk paced by the images. */
const NO_LOAD = () => false

/** The pace of the page's images: `submitted()`, which the frame calls once an image's encoder went, lets the chunk waiting go; a
 *  chunk takes `shareMs()` of an image; `asked()` is held once a build waits for its turn — at once while one does —, one wait
 *  shared by all who ask, told by the next `turn`, never while `loading`, which takes none. Nothing is made by `submitted`, called
 *  every image. */
export function createImagePace(
  shareMs: () => number | undefined,
  loading: () => boolean = NO_LOAD,
) {
  let release: (() => void) | undefined
  const asking = sharedWait()
  return {
    shareMs,
    loading,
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
      asking.tell()
      return turn
    },
    submitted() {
      const go = release
      release = undefined
      go?.()
    },
    asked: () => (release ? AT_ONCE : asking.wait()),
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
 *  sequence of images build a field in the same images, as its frame budget stands (`sessionFrameBudget`, #1598). While the session is
 *  `loading` — its first image not shown, which waits for the fields its traces reach (`sessionFields.ts`) —, no image is watched: a
 *  chunk takes the whole frame of the slowest display drawn for (`FALLBACK_REFRESH_MS`), the share every loading step takes of the
 *  main thread then (`../../../frame/loop/firstImage.ts`), known whether the refresh is measured or not — where the share of the
 *  refresh sent nothing till the clock found a period, then a 1.7 ms chunk an image: the mirror chart's five fields landed 1.0 to
 *  1.6 s after its first image (#1599). */
export const imageShareMs = (
  refreshMs: number | null,
  headroomPercent: number,
  standing: boolean,
  loading: boolean,
) =>
  standing
    ? Infinity
    : loading
      ? FALLBACK_REFRESH_MS
      : refreshMs === null
        ? undefined
        : (refreshMs * headroomPercent) / 100

/** The kernel of `device`: measures the jobs it is asked one after another through one line of chunks (`createVoxelLine`) and hands
 *  each one's results back in order as `pace` lets it. What its chunks took is read from one job to the next (`Sizing`): the part every
 *  chunk pays and the knee are the device's, so the next mesh's first chunk is sized where the last one's came to — where each began
 *  again at 64 workgroups and doubled at most, so a mesh of some 80 000 voxels, the mirror chart's, was over before its chunks were of
 *  the share's size. It tells its program (`KernelProgram`) and when every voxel asked is sent (`KernelLine`). */
export function createVoxelKernel(
  device: GPUDevice,
  pace: VoxelPace,
  signal?: AbortSignal,
): VoxelKernel & KernelProgram & KernelLine {
  const sizing: Sizing = { times: noChunkTimes(), threadVoxelMs: 0, largest: 0 }
  const program: KernelProgram = {
    ready: () => landed.has(device) || pace.shareMs() === Infinity,
    program: programOf(device).then(
      () => undefined,
      () => undefined,
    ),
  }
  const { measure, sent } = createVoxelLine(device, programOf, pace, sizing, signal)
  return Object.assign(measure, program, { sent })
}
