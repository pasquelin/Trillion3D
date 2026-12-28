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

/** Whether the session dithers the rows that arrive: the switch on, and never in reference mode,
 *  whose image clock stands while a capture draws — a dither running then would stay where it is. */
const dithers = (rt: Pick<WebgpuPagesCore, 'context'>) =>
  !rt.context.reference && readLoading(rt, 'loadingDither')

/** Whether this image of `rt` dithers the rows that arrive (the graph frame's `arrive`): the session
 *  dithers them (`dithers`), the page's own view, no capture. */
export const arrivalShown = (rt: WebgpuPagesRuntime) =>
  !rt.capture.capturing && rt.views.active === rt.views.main && dithers(rt)

/**
 * Whether page record `rec`, resident from now on, is stamped as it arrives: once an image was put
 * on the canvas (`ImageDelay.put`) — after the first image, or during an unveiled load
 * (`loadingVeil` off), whose images are shown as they are drawn (`../loop/firstImage.ts`); a row
 * that arrives during the first shown image's work is no stamp, that image drawn whole —, the session
 * dithering (`dithers`), an opaque or cutout record (`transparent` ones draw in the blend pass) of a root cluster — no
 * coarser level of its mesh stood for it, a flat cut's page too —, of no HLOD world page (each
 * takes over from actors or from another level), and of no mesh that takes over from its stand-in
 * (`handsOver`). A finer page that lands while its root's dither runs takes the root's stamp
 * (`../../geometry/cluster/clusterResidency.ts`, `arrivalOf`). Any other row that replaces another appears at once: the dither would open a hole where
 * the other stood. A record is shared by every placement of its mesh: the decode drops its stamp
 * for a placement a world's switch draws (`PLACEMENT_WORLD_SWITCHED`), which shows as the switch
 * hides its actor.
 */
export const stampsArrival = (rt: WebgpuPagesCore, rec: PageRec) =>
  rt.run.delay.put > 0 &&
  !rec.transparent &&
  rec.parentError == null &&
  rec.hlodLayer === undefined &&
  !handsOver(rec.url) &&
  dithers(rt)
