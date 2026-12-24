import type { EngineCamera } from '../../camera/engineCamera.ts'
import {
  writeSelectionPlanes,
  writeSelectionProjection,
} from '../../gpu/core/selectionProjection.ts'
import { clipWindowMatrix4 } from '../../../../math/src/projection/clip.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { BECAUSE } from '../../diagnostic/why/names.ts'
import {
  OCCLUSION_STILL,
  OCCLUSION_UNASKED,
  twoPassOf,
} from '../../geometry/dag/shader/occlusionWgsl.ts'

/** The widened render matrix of a resting cut, written each image it rests: no number allocated in a frame. */
const WIDENED = /* @__PURE__ */ new Float64Array(16)

/** The pixels a resting cut's view is widened by on each side: past the antialiasing jitter, which moves the image by half a pixel at
 *  most (`../../post/taa/jitter.ts`), whatever the grid it is drawn in. */
const REST_MARGIN_PIXELS = 1

/** Whether the last readback says the occlusion hides nothing: its counts are zero because the cut tested it, in two passes, or is itself a
 *  rest one such cut proved. A cut made while no pyramid stood, or before the host asked the occlusion, counts zero having tested nothing: a
 *  view that rested on it would draw what is hidden for as long as it stands (#1773). Where the host asks none (`asked`), none is lost. */
function restProved(
  run: Pick<WebgpuPagesRuntime['run'], 'occluded' | 'postHidden' | 'cutOcclusion'>,
  asked: boolean,
) {
  if (run.occluded !== 0 || run.postHidden !== 0) return false
  return (
    !asked || twoPassOf({ occlusion: run.cutOcclusion }) || run.cutOcclusion === OCCLUSION_STILL
  )
}

/**
 * A STILL VIEW'S CUT (#1598): the main view's, following its camera, rests in an image of a view the hold holds still, which a
 * measurement forces (`BECAUSE.forced`, `../loop/hold.ts`), or in the image the hold establishes the view on before it holds it
 * (`run.stillImage`) — the frame's signature leaves the post pass out (`postDrawCalls`), so that image holds as a cut in two passes
 * would —, where its last readback was cut under the camera and the poses in place (`cutPosesHeld`) and its
 * occlusion, tested, hid nothing (`restProved`): its planes and render matrix are then the
 * camera's own, widened by `REST_MARGIN_PIXELS` on each side — every cluster a jittered image of it draws is kept, the others draw no
 * pixel —, written over the jittered ones, the same at every image; its occlusion is turned off and no pixel centre culls a box
 * (`OCCLUSION_STILL`, `./gpuCut.ts`): where the occlusion hid nothing, it keeps every cluster the image draws, and the clusters that
 * cover no pixel centre on some phase of the jitter besides — a few more, drawn at no pixel of this phase. Cut so once, the cut stands (`../../geometry/dag/cutStands.ts`): the images after
 * draw its lists, and nothing is encoded again till a camera, a pose, a page or a readback moves. Whether it rests.
 */
export function restCut(
  rt: Pick<WebgpuPagesRuntime, 'run' | 'views' | 'gpu'>,
  cam: EngineCamera,
  /** Whether the host and the image ask the occlusion in two passes. */
  asked: boolean,
) {
  const { run, views, gpu } = rt
  // The main view's cut follows its camera: none is frozen (`cullStep`, `./cutFreeze.ts`).
  if (views.active !== views.main || run.cullView) return false
  // The image asked now (`imageAsked.verdict`, set by the hold till the image is drawn or not), forced, or the one the hold establishes
  // the view on and then holds (`stillImage`): its cut is the one the images forced after it find standing.
  const { verdict, because } = run.imageAsked
  if (verdict < 0 || (because !== BECAUSE.forced && !run.stillImage)) return false
  if (!run.gpuSelection || !run.gpuMetricsReady || !run.cutPosesHeld) return false
  if (!restProved(run, asked)) return false
  const size = gpu.targetSize,
    [width, height] = size,
    margin = 2 * REST_MARGIN_PIXELS
  clipWindowMatrix4(
    WIDENED,
    cam.viewProjection,
    width / (width + margin),
    height / (height + margin),
    0,
    0,
  )
  const uniforms = run.selectionUniforms
  writeSelectionProjection(uniforms, cam, WIDENED, size)
  writeSelectionPlanes(uniforms, cam, WIDENED)
  // It runs in one pass: its occlusion hid nothing, and no pixel centre culls a box.
  uniforms.occlusion = asked ? OCCLUSION_STILL : OCCLUSION_STILL | OCCLUSION_UNASKED
  return true
}
