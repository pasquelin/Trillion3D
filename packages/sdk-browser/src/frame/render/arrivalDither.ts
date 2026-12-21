import { contextReader } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { LOADING_RULES } from '../../../../sdk-core/src/contracts/loadingOptions.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import { handsOver } from '../../geometry/streaming/handOver.ts'
import type { WebgpuPagesCore, WebgpuPagesRuntime } from '../backend/runtime.ts'

/**
 * WHERE THE ROWS THAT ARRIVE ARE DITHERED (`loadingDither`, `../../visibility/arrival.ts`): which
 * records the host stamps, and which images cut them.
 */

const readLoading = contextReader(LOADING_RULES)

/** Whether this image of `rt` dithers the rows that arrive (the graph frame's `arrive`): the switch
 *  on, the page's own view, no capture. */
export const arrivalShown = (rt: WebgpuPagesRuntime) =>
  !rt.capture.capturing && rt.views.active === rt.views.main && readLoading(rt, 'loadingDither')

/**
 * Whether page record `rec`, resident from now on, is stamped as it arrives: once an image was put
 * on the canvas (`WebgpuRunState.imagesShown`) — after the first image, or during an unveiled load
 * (`loadingVeil` off), whose images are shown as they are drawn (`../loop/firstImage.ts`); a row
 * that arrives during the first shown image's work is no stamp, that image drawn whole —, the switch
 * on, an opaque or cutout record (`transparent` ones draw in the blend pass) of a root cluster — no
 * coarser level of its mesh stood for it, a flat cut's page too —, of no HLOD world page (each
 * takes over from actors or from another level), and of no mesh that takes over from its stand-in
 * (`handsOver`). A row that replaces another appears at once: the dither would open a hole where
 * the other stood. A record is shared by every placement of its mesh: the decode drops its stamp
 * for a placement a world's switch draws (`PLACEMENT_WORLD_SWITCHED`), which shows as the switch
 * hides its actor.
 */
export const stampsArrival = (rt: WebgpuPagesCore, rec: PageRec) =>
  rt.run.imagesShown > 0 &&
  !rec.transparent &&
  rec.parentError == null &&
  rec.hlodLayer === undefined &&
  !handsOver(rec.url) &&
  readLoading(rt, 'loadingDither')
