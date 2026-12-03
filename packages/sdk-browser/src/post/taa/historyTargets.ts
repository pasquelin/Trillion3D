import { loadOnlyUsage } from '../../gpu/core/loadOnlyTarget.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { keptTexture } from './keptTexture.ts'
import { slotsOf } from './historyFrames.ts'
import {
  halfImageBytes,
  historyBytesPerPixel,
  isUpscaled,
  type HistoryShape,
} from './historyShape.ts'
import { analysisBytes } from './analysisTargets.ts'
import type { AnalysisStep } from './levels.ts'
import { outputBytes, resolveTarget } from './historyResolve.ts'
import { halfSize } from '../filters/levelSizes.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'

/** One frame of the history: its colour, and its validity (`HistoryFormats.validity`). */
export interface HistoryFrame {
  color: GPUTextureView
  validity: GPUTextureView
}

/** The temporal pass's target bytes for a frame of `size` with the history `shape`: the history's
 *  frames at its size, the half-size image beside the display's colour, the resolve's output where
 *  the history is larger than the display, and the analysis's targets at its render size — the
 *  render targets' own, the largest a frame is drawn at, so no scale under it remakes them
 *  (`analysis.ts`) — and on its grid of `step`, the shading and flicker histories among them. */
export const taaTargetBytes = (
  size: { width: number; height: number; renderWidth: number; renderHeight: number },
  shape: HistoryShape,
  step: AnalysisStep,
) =>
  shape.width * shape.height * historyBytesPerPixel(shape) +
  halfImageBytes(shape.displayWidth, shape.displayHeight, shape.formats.color) +
  (isUpscaled(shape) ? outputBytes(size.width, size.height, shape.formats.color) : 0) +
  analysisBytes(size.renderWidth, size.renderHeight, shape, step, 0)

/** The frames of a history of `shape` and the half-size image of the display's, their textures kept
 *  in `textures`. */
function makeHistoryFrames(device: GPUDevice, textures: GPUTexture[], shape: HistoryShape) {
  const usage = loadOnlyUsage()
  const target = (label: string, format: GPUTextureFormat, width: number, height: number) => {
    return keptTexture(device, textures, {
      label,
      size: { width, height },
      format,
      usage,
    }).createView()
  }
  const frames: HistoryFrame[] = []
  for (let i = 0; i < slotsOf(shape.sequence); i++)
    frames.push({
      color: target(`Trillion3D TAA history ${i}`, shape.formats.color, shape.width, shape.height),
      validity: target(
        `Trillion3D TAA validity ${i}`,
        shape.formats.validity,
        shape.width,
        shape.height,
      ),
    })
  const [halfWidth, halfHeight] = halfSize(shape.displayWidth, shape.displayHeight)
  const half = target('Trillion3D TAA output half', shape.formats.color, halfWidth, halfHeight)
  return { frames, half }
}

/** What `allocateFrames` writes of the history's targets (`createTaaHistoryTargets`). */
interface FrameFields {
  shape: HistoryShape | undefined
  frames: HistoryFrame[]
  half: GPUTextureView | undefined
  width: number
  height: number
  bytes: number
  drop(): void
}

/** The frames of `shape` made into `targets`, their textures kept in `textures`, the former ones
 *  dropped (`drop`). */
function allocateFrames(
  device: GPUDevice,
  textures: GPUTexture[],
  targets: FrameFields,
  shape: HistoryShape,
) {
  targets.drop()
  targets.shape = shape
  const { frames, half } = makeHistoryFrames(device, textures, shape)
  appendAll(targets.frames, frames)
  targets.half = half
  targets.width = shape.width
  targets.height = shape.height
  targets.bytes = textures.length
    ? shape.width * shape.height * historyBytesPerPixel(shape) +
      halfImageBytes(shape.displayWidth, shape.displayHeight, shape.formats.color)
    : 0
}

/** The temporal pass's history frames (`historyFrames.ts`) at the history's size, each a colour and
 *  its validity, and the half-size image of the display's the update or the resolve writes beside
 *  the colour: none until `allocate`. The image a diagnostic view shows (`view`) is made beside
 *  them by the first image that shows one, and given back with them. */
export function createTaaHistoryTargets(device: GPUDevice) {
  const textures: GPUTexture[] = []
  /** The view's target, none until an image shows a view; its bytes, those the frame counted. */
  let shown: GPUTextureView | undefined
  let shownBytes = 0,
    counted = 0
  // Its size and bytes data fields written by the calls that move them, never an accessor: one
  // would make the targets a dictionary.
  const targets = {
    /** What the frames were made as, none before `allocate`. */
    shape: undefined as HistoryShape | undefined,
    /** The frames, by slot. */
    frames: [] as HistoryFrame[],
    /** The half-size image of the display's, written by the pass beside its colour: the scene's chain
     *  reads it; none before `allocate`. */
    half: undefined as GPUTextureView | undefined,
    /** The history's size, 0 × 0 before `allocate`. */
    width: 0,
    height: 0,
    /** Bytes of the targets as allocated, the view's among them once made. */
    bytes: 0,
    drop() {
      // This image's commands may still name them: retired, destroyed after the frame's submit.
      for (const texture of textures) retire(device, texture)
      textures.length = 0
      targets.frames.length = 0
      targets.half = undefined
      targets.shape = undefined
      shown = undefined
      targets.width = targets.height = targets.bytes = shownBytes = counted = 0
    },
    /** The image a diagnostic view shows (`viewOut`, `resolveWgsl.ts`), in place of the colour the
     *  composition or the resolve reads: at the history's size in its colour format, made as the
     *  resolve makes its output (`resolveTarget`) by the first image that shows a view, its bytes
     *  counted with the frames' (`bytes`, `uncounted`), given back with them (`drop`). */
    view(): GPUTextureView {
      const { shape } = targets
      if (!shape) throw new Error('TAA_TARGETS_MISSING')
      if (!shown) {
        const { width, height } = shape,
          format = shape.formats.color
        shown = resolveTarget(device, textures, 'Trillion3D TAA view', format, width, height)
        shownBytes = outputBytes(width, height, format)
        targets.bytes += shownBytes
      }
      return shown
    },
    /** The bytes the view's target made since last asked: what the frame's target bytes add. */
    uncounted: () => -counted + (counted = shownBytes),
    /** Makes the frames of `shape`, the former ones dropped (`allocateFrames`). */
    allocate(shape: HistoryShape) {
      allocateFrames(device, textures, targets, shape)
    },
  }
  return targets
}
