import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { frontStamp } from '../../../../lighting/reflections/frontLayer.ts'
import { planMapSettings } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowMapSettings.ts'
import {
  marksFrontPages,
  marksTranslucentPages,
  tracesTranslucent,
} from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import { viewMarking, type PagedShadowMarkingFront } from '../markingPass.ts'
import { waterDepthPrepassWanted } from '../../../water/engine.ts'

/** @internal What the marking of this image marks past the coarse pages (`viewMarking`), under the settings the
 *  maps are planned with (`planMapSettings`): the one rule the pipelines made, the froxels' and the
 *  water's depth follow. */
export const viewMarkingOf = (rt: WebgpuPagesRuntime) => viewMarking(planMapSettings(rt).shadows)

/** What a marking marks past the coarse pages (`viewMarking`). */
export type PagedShadowViewMarking = ReturnType<typeof viewMarking>

/**
 * Whether the scene's thin water is to have its depth drawn before a marking, which then
 * marks the pages at the water's surface — from the pixels in the pixel pass, from the froxels
 * in a pass of their own (`createFroxelMarking`): the view marks pages, and the water is drawn
 * (`thinWater`) with its depth pass (`thinWaterDepthPrepass`). What the marking's
 * pipelines are made for, whether or not this image marks a page the water reads. `marking` is the view's
 * (`viewMarkingOf`), read once by the caller from the settings it holds.
 */
export const marksWater = (rt: WebgpuPagesRuntime, marking: PagedShadowViewMarking) =>
  marking !== 'none' && marking !== 'dense' && waterDepthPrepassWanted(rt)

/** Whether the water's depth is to be drawn before this image's marking: pages the water reads are
 *  marked (`marksTranslucentPages`) at its surface (`marksWater`). */
export const drawsWaterBeforeMarking = (rt: WebgpuPagesRuntime) =>
  marksTranslucentPages(rt) && marksWater(rt, viewMarkingOf(rt))

/**
 * Whether the transparents' front pass is to be drawn before this image's marking: pages the
 * translucent surfaces read are marked from the pixels, and their shadow is traced (`marksFrontPages`). The marking then reads the layer of its own image, the
 * one its fragments' shadows are read from; the pass is the image's one front pass, drawn sooner.
 */
export const drawsFrontBeforeMarking = (rt: WebgpuPagesRuntime) =>
  marksFrontPages(rt) && viewMarkingOf(rt) === 'pixels'

/**
 * THE TRANSLUCENT FRONT LAYER THE PAGE MARKING READS, where the project traces the translucent
 * surfaces' shadow (`shadowTranslucentQuality` above 0): the layer of the transparents' front pass
 * (`encodeFrontPass`) where it was drawn in this image, ahead of the marking
 * (`drawsFrontBeforeMarking`). None — the marking without it — where the setting is 0 or the image
 * drew no front pass yet (no transparent in it, its stage compiling).
 */
export function markingFrontLayer(rt: WebgpuPagesRuntime): PagedShadowMarkingFront | undefined {
  const front = rt.gpu.reflection?.front
  return tracesTranslucent(rt) && front?.drawn === frontStamp(rt.run.frame) ? front : undefined
}
