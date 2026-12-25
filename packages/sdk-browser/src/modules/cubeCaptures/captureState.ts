import { postSamplers } from '../../gpu/core/postSamplers.ts'
import type { CubeCaptureSettings } from '../../../../sdk-core/src/contracts/cubeCaptureOptions.ts'
import type { ResolvedCubeCapture } from '../../../../sdk-core/src/scene/cubeCapture/contracts.ts'
import { createFilterStage, type FilterStage } from '../sky/skyLight/engine.ts'
import type { CubeCaptureHearers } from './captureRun.ts'
import { CAPTURE_COPY_LAYOUT } from './captureWgsl.ts'
import { CAPTURE_BLOCK_WORDS } from '../../lighting/cubeCapture/layout.ts'
import { createCubeCapturePipelines } from './pipelines.ts'
import type { Begun, CaptureHeld } from './schedule.ts'
import type { CaptureTargets } from './targets.ts'
import { noSeenReads, type SeenReads } from './seenRead.ts'
import { uniformBuffer } from '../../gpu/core/uniformBlock.ts'

/** WHAT THE CUBE CAPTURES HOLD (`capture.ts`): what a run is told, and the state their looks and runs share. */

/** What `run` is told besides the host: the scene's captures, the settings, and the distance in metres past which the capture holds the sky
 *  (the sky light's threshold) where a sky light that is not static shines, else none. */
export interface CaptureRun {
  /** The store's revision: the records are written again when it moves. */
  readonly revision: number
  readonly captures: readonly ResolvedCubeCapture[]
  readonly settings: CubeCaptureSettings
  readonly skyDistance?: number
}

/** Whether a pipeline is compiled: a module's predicate, a look at the captures making none. */
export const isCompiled = (pipeline: { readonly ready: boolean }) => pipeline.ready
/** Whether the device refused a pipeline for good. */
export const isRefused = (pipeline: { readonly unavailable: boolean }) => pipeline.unavailable

/** What the captures hold: their programs and the filter stage of the sky light's, the captures by id, the records' buffer and their
 *  words, the face copy's words, the depth bound where a face has none, the cube array, and where the runs and the looks stand. */
export interface CaptureState {
  readonly device: GPUDevice
  readonly told: CubeCaptureHearers
  readonly own: ReturnType<typeof createCubeCapturePipelines>
  readonly stage: FilterStage
  readonly held: Map<string, CaptureHeld>
  readonly sampler: ReturnType<typeof postSamplers>
  readonly block: GPUBuffer
  readonly words: Float32Array
  readonly copyWords: Float32Array
  readonly copyUints: Uint32Array
  readonly noDepth: GPUTexture
  /** The view of `noDepth` a face with no depth binds, made with it. */
  readonly noDepthView: GPUTextureView
  targets: CaptureTargets | undefined
  /** The capture being redone a face per image, none between two. */
  redo: Redo | undefined
  /** How many changes of the scene were told (`touched`): the look a change is stamped with. */
  look: number
  /** Whether the last run drew a capture whole: the next draws a face first (`nextToDraw`). */
  lastWhole: boolean
  /** The small buffers what each capture saw is read back into (`seenRead.ts`). */
  readonly seenReads: SeenReads
  running: boolean
  /** Set by `dispose`: a capture still drawing leaves the buffers it freed alone. */
  disposed: boolean
  /** What the records were last written for: the store's revision and `version`, which moves when a capture is made or lost. */
  written: string
  version: number
  /** The run of the last look at the captures, the `version` it saw, and how many it found due. */
  looked: CaptureRun | undefined
  lookedVersion: number
  dueCount: number
  latest: CaptureRun | undefined
}

/** The captures' state as they start: their programs, buffers and textures made, no cube array, nothing looked at. */
export function captureState(device: GPUDevice, told: CubeCaptureHearers): CaptureState {
  const own = createCubeCapturePipelines(device, told.failed, told.landed)
  const stage: FilterStage = createFilterStage(device, own.cube.pipelines)
  const held = new Map<string, CaptureHeld>()
  const sampler = postSamplers(device)
  const block = uniformBuffer(device, 'Trillion3D cube capture records', CAPTURE_BLOCK_WORDS * 4)
  const words = new Float32Array(CAPTURE_BLOCK_WORDS)
  const copyWords = new Float32Array(CAPTURE_COPY_LAYOUT.words)
  const copyUints = new Uint32Array(copyWords.buffer)
  const noDepth = device.createTexture({
    label: 'Trillion3D cube capture no depth',
    size: { width: 1, height: 1 },
    format: 'depth32float',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
  return {
    device,
    told,
    own,
    stage,
    held,
    sampler,
    block,
    words,
    copyWords,
    copyUints,
    noDepth,
    noDepthView: noDepth.createView(),
    targets: undefined,
    redo: undefined,
    look: 0,
    lastWhole: false,
    seenReads: noSeenReads(),
    running: false,
    disposed: false,
    written: '',
    version: 0,
    looked: undefined,
    lookedVersion: 0,
    dueCount: 0,
    latest: undefined,
  }
}

/** The capture being redone a face per image (`redoFace`, `captureDraw.ts`): its name, what it was held as, the cube array its faces
 *  are drawn into, the face drawn next and the look it began at. */
interface Redo {
  readonly id: string
  readonly at: CaptureHeld
  readonly targets: CaptureTargets
  face: number
  /** Its drawing begun: the look and the drawing's number (`beginDrawing`). */
  readonly begun: Begun
}
