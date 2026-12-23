import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import { stampFor } from '../../../../gpu/core/stampOnSubmit.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import {
  cameraSeen,
  NEVER_SEEN,
  previousCameraOf,
} from '../../../../frame/backend/state/previousCamera.ts'
import { frontStamp } from '../../../../lighting/reflections/frontLayer.ts'
import { planMapSettings } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowMapSettings.ts'
import {
  marksSunPages,
  tracesTranslucent,
} from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import { matrixAtRenderOrigin } from '../../../../../../math/src/projection/renderOrigin.ts'
import { viewMarking, type PagedShadowMarkingFront } from '../markingPass.ts'
import { waterDepthPrepassWanted, waterShown } from '../../../water/engine.ts'
import { viewState } from '../../../../frame/backend/state/viewState.ts'

/** The image the marking last ran for: its number among the images counted (`WebgpuRun.images`,
 *  what the view's camera of the image before is asked by), its frame's (`WebgpuRun.frame`, what
 *  the front layer's stamp keys) and the size it drew at. */
export interface PagedShadowFrontSeen {
  image: number
  frame: number
  width: number
  height: number
}

/** A marking that has run for no image. */
const newFrontSeen = (): PagedShadowFrontSeen => ({
  image: NEVER_SEEN,
  frame: NEVER_SEEN,
  width: 0,
  height: 0,
})

/** Each view's last marking (`PagedShadowFrontSeen`): the views drawn beside one another each read
 *  the front layer of their own image before, which another view's marking would otherwise take the
 *  place of. Nothing to release with the view. */
const frontSeens = viewState<PagedShadowFrontSeen>(() => {})

/** The drawn view's last marking, made at its first ask. */
export function frontSeenOf(rt: Pick<WebgpuPagesRuntime, 'gpu'>) {
  let seen = frontSeens.get(rt.gpu)
  if (!seen) frontSeens.set(rt.gpu, (seen = newFrontSeen()))
  return seen
}

/** The new front layer, its matrix and size made once. */
export const newMarkingFront = (): PagedShadowMarkingFront => ({
  depth: undefined as never,
  sameImage: false,
  previousViewProjection: new Float64Array(16),
  size: [0, 0],
})

/** The camera of the image `image` (of frame `frame`), the marking's last, where that image is the
 *  one drawn just before this one and drew a front pass of its own (`front.drawn` is its frame's
 *  stamp); none otherwise. */
function historyCamera(rt: WebgpuPagesRuntime, image: number, frame: number) {
  const before = cameraSeen(previousCameraOf(rt), image)
  return before && rt.gpu.reflection?.front.drawn === frontStamp(frame) ? before : undefined
}

/** @internal What the marking of this image marks past the coarse pages (`viewMarking`), under the settings the
 *  maps are planned with (`planMapSettings`): the one rule the pipelines made, the froxels' and the
 *  water's depth follow. */
export const viewMarkingOf = (rt: WebgpuPagesRuntime) => viewMarking(planMapSettings(rt).shadows)

/** What a marking marks past the coarse pages (`viewMarking`). */
export type PagedShadowViewMarking = ReturnType<typeof viewMarking>

/**
 * Whether the scene's thin water is to have its depth drawn before a marking, which then
 * marks the suns' pages at the water's surface — from the pixels in the pixel pass, from the froxels
 * in a pass of their own (`createFroxelMarking`): the view marks pages, and the water is drawn
 * (`thinWater`) with its depth pass (`thinWaterDepthPrepass`). What the marking's
 * pipelines are made for, whether or not this image marks a sun's pages. `marking` is the view's
 * (`viewMarkingOf`), read once by the caller from the settings it holds.
 */
export const marksWater = (rt: WebgpuPagesRuntime, marking: PagedShadowViewMarking) =>
  marking !== 'none' && marking !== 'dense' && waterDepthPrepassWanted(rt)

/** Whether the water's depth is to be drawn before this image's marking: a sun's pages are marked
 *  (`marksSunPages`) at the water's surface (`marksWater`), which is in view (`waterShown`). */
export const drawsWaterBeforeMarking = (rt: WebgpuPagesRuntime) =>
  marksSunPages(rt) && marksWater(rt, viewMarkingOf(rt)) && waterShown(rt)

/**
 * Whether the transparents' front pass is to be drawn before this image's marking: a sun's pages are
 * marked (`marksSunPages`) from the pixels, the translucent surfaces' shadow is traced
 * (`shadowTranslucentQuality` above 0) and the image before left the marking no front layer to read
 * (`markingFrontLayer`) — a first image, a camera cut, an image before that drew none —, so the
 * marking reads the layer of its own image.
 */
export const drawsFrontBeforeMarking = (rt: WebgpuPagesRuntime) =>
  marksSunPages(rt) && viewMarkingOf(rt) === 'pixels' && tracesTranslucent(rt) && !frontHistory(rt)

/** The camera of the drawn view's last marked image, where it holds a front layer to read
 *  (`historyCamera`). */
function frontHistory(rt: WebgpuPagesRuntime) {
  const seen = frontSeens.get(rt.gpu)
  return seen && historyCamera(rt, seen.image, seen.frame)
}

/**
 * THE TRANSLUCENT FRONT LAYER THE PAGE MARKING READS, where the project traces the translucent
 * surfaces' shadow (`shadowTranslucentQuality` above 0): the layer of the transparents' front pass
 * (`encodeFrontPass`) in the depth pyramid's level 0 —
 * - this image's own where the front pass was drawn before the marking (`drawsFrontBeforeMarking`),
 *   read at the pixel (`held.sameImage`);
 * - else the layer the image before drew, after the marking of its own image, with that image's
 *   camera and the size it drew at: none where that image drew no front pass or none of its own
 *   (`front.drawn` is not the image the marking last ran for) or is not the image drawn just before
 *   this one (`cameraSeen`).
 * None — the marking without it — where the setting is 0 or where no depth pyramid is in place.
 * Notes this image in `seen`, whatever it finds, for the next, once `encoder` is submitted
 * (`stampFor`): an image asked and not drawn leaves the image before's.
 */
export function markingFrontLayer(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  seen: PagedShadowFrontSeen,
  held: PagedShadowMarkingFront,
) {
  const { gpu, vis, run } = rt
  const { image, frame, width, height } = seen
  const [drawnWidth, drawnHeight] = gpu.targetSize
  const next = stampFor(encoder, seen)
  next.set('image', run.images)
  next.set('frame', run.frame)
  next.set('width', drawnWidth)
  next.set('height', drawnHeight)
  const depth = vis.gpuHiz?.depth()?.resources[0]
  if (!tracesTranslucent(rt) || !depth) return undefined
  held.sameImage = gpu.reflection?.front.drawn === frontStamp(run.frame)
  if (!held.sameImage) {
    const before = historyCamera(rt, image, frame)
    if (!before) return undefined
    // The camera of that image, referred to this image's eye: the shifted positions the pass holds.
    matrixAtRenderOrigin(held.previousViewProjection, before.viewProjection, cam.eye)
    held.size[0] = width
    held.size[1] = height
  }
  held.depth = depth
  return held
}
