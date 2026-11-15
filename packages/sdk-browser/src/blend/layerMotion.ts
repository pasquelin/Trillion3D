import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { taaWanted } from '../frame/backend/state/gpu.ts'
import { createLayerMotionTarget, heldLayerMotion } from './layerMotionHeld.ts'
import { matrixAtRenderOrigin } from '../../../math/src/projection/renderOrigin.ts'
import { packDoubles } from '../../../math/src/float/splitDouble.ts'
import {
  LAYER_MOTION_BINDINGS,
  LAYER_MOTION_VIEW_BYTES,
  layerMotionLayout,
} from './layerMotionWgsl.ts'
import { frameRecord } from '../frame/frameRecord.ts'

/*
 * THE LAYERS' MOTION, what the layers' motion pass draws (`drawLayerMotion`, `layerMotionWgsl.ts`) and
 * the temporal pass reads (`TaaInputs.layerMotion`, `followedVector`). Drawn only where the temporal
 * pass runs with a history, the layers are drawn at the image's size, and the image is not still
 * (`Velocity.still`, the velocity stage's verdict: the camera, a placement, a deformation, an offset
 * whose motion reads a clock, or the resources moved) — a layer standing still over a scene that
 * moves gives the history a motion of its own too, none. A still image writes no byte and draws no
 * pass: its vectors are all none.
 *
 * Each layer's motion is its placement's, as the velocity stage measures the opaque surfaces': the
 * pose the cut's worlds hold against the pose the last drawn frame drew, the one record of them
 * (`../geometry/dag/previousPoses.ts`), read by the pass's vertex stage at the item's placement
 * (`BlendItem.placement`, `layerBefore`). The CPU writes the view alone: this image's view-projection
 * and the last image's, both anchored at the eye, the render grid and the eye — 192 bytes an image
 * that draws the pass, nothing per item.
 *
 * The target (`LAYER_MOTION_FORMAT`, four bytes a pixel at the targets' size) is a member of the
 * frame's target set (`gpu.layerMotion`): their plan counts it where the temporal pass runs over
 * layers that draw a motion (`programsMoved`, `frameTargetAllocation`), funded with them before the
 * pools, made with them (`buildTargets`), traded and given back with them (`targetsSet.ts`); a need
 * that comes or goes asks the targets again (`targetsFit`). No frame makes nor frees it.
 */

/** The view uniform's words: this image's view-projection without jitter and the last image's, both
 *  anchored at the eye, the render grid, the eye in single precision, then in doubles. */
const viewWords = new Float32Array(LAYER_MOTION_VIEW_BYTES / 4)
const viewInts = new Uint32Array(viewWords.buffer)
/** Where each part lies in `viewWords`. */
const VIEW = { now: 0, before: 16, render: 32, eye: 36, exactEye: 40 } as const
/** The eye the matrices are anchored at: the single-precision one the stage subtracts. */
const anchor = new Float64Array(3)

/** The view's layers' motion, made at its first image that draws it: its uniform, and its group over
 *  the uniform and the cut's poses now and before as they stand — made again where a table grew, its
 *  view another (`GpuSelection.worlds`, `.previous`: read at each use). */
function layerMotionOf(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  worlds: GPUTextureView,
  previous: GPUTextureView,
) {
  let made = heldLayerMotion.get(rt.gpu)
  if (!made || made.device !== device) {
    // One made on another device goes the way the view's own goes (`heldLayerMotion`).
    if (made) heldLayerMotion.release(rt.gpu)
    const view = device.createBuffer({
      label: 'Trillion3D layers motion view',
      size: LAYER_MOTION_VIEW_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })
    made = { device, view, group: undefined, worlds: undefined, previous: undefined }
    heldLayerMotion.set(rt.gpu, made)
  }
  if (!made.group || made.worlds !== worlds || made.previous !== previous) {
    made.group = device.createBindGroup({
      label: 'Trillion3D layers motion',
      layout: layerMotionLayout(device),
      entries: [
        { binding: LAYER_MOTION_BINDINGS.view, resource: { buffer: made.view } },
        { binding: LAYER_MOTION_BINDINGS.worlds, resource: worlds },
        { binding: LAYER_MOTION_BINDINGS.previous, resource: previous },
      ],
    })
    made.worlds = worlds
    made.previous = previous
  }
  return made
}

/** Makes the target into the set of frame targets being built at the render size `width`×`height`
 *  (`buildTargets`), whose plan counted it (`programsMoved`, `frameTargetAllocation`): its bytes are
 *  the set's, made, traded and given back with it — a set built beside those in place holds its own,
 *  theirs untouched. */
export function makeLayerMotionTarget(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  width: number,
  height: number,
) {
  rt.gpu.layerMotion = createLayerMotionTarget(device, width, height)
}

/**
 * The layers' motion this image draws (`drawLayerMotion`): its target and its group, the view written,
 * where the temporal pass runs with a history and the image is not still (`Velocity.still`), the
 * frame's targets hold the target and the cut its poses; none else, nothing written.
 */
export function layerMotionPass(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { gpu, run } = rt
  const state = gpu.temporal?.frame,
    velocity = gpu.velocity,
    selection = run.gpuSelection,
    cam = run.gate.cam
  if (!taaWanted(gpu) || !state?.hasHistory || !velocity?.measured || velocity.still)
    return undefined
  // The frame's targets hold none — their plan did not count it (`programsMoved`): the budget refused
  // it at this size (`dropLayerMotion`), or the set in place was built before the need, which the
  // next frame's entry asks again (`targetsFit`) —: the image follows no layer's motion.
  const target = gpu.layerMotion?.view
  if (!target || !selection) return undefined
  const made = layerMotionOf(rt, device, selection.worlds, selection.previous)
  const eye = cam.eye
  for (let a = 0; a < 3; a++) anchor[a] = viewWords[VIEW.eye + a] = Math.fround(eye[a]!)
  matrixAtRenderOrigin(viewWords, cam.viewProjection, anchor, VIEW.now)
  matrixAtRenderOrigin(viewWords, state.before.viewProjection, anchor, VIEW.before)
  const [width, height] = gpu.targetSize
  viewWords[VIEW.render] = width
  viewWords[VIEW.render + 1] = height
  viewWords[VIEW.render + 2] = 1 / width
  viewWords[VIEW.render + 3] = 1 / height
  packDoubles(viewInts, VIEW.exactEye, eye, 0, 3)
  device.queue.writeBuffer(made.view, 0, viewWords)
  motionDrawn.view = target
  motionDrawn.group = made.group!
  return motionDrawn
}

/** What the pass draws with, rewritten by each image. */
const motionDrawn = frameRecord({
  view: undefined as unknown as GPUTextureView,
  group: undefined as unknown as GPUBindGroup,
})
