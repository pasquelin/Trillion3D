import type { VsmFramePlan } from '../../../lighting/shadows/vsm/frameSetup.ts'

/**
 * WHETHER THE VIRTUAL SHADOW MAPS HAVE SETTLED, and their contents' version, from their own state:
 * what a capture waits for (`shadowsUnsettled`) and what restarts a still temporal average
 * (`shadowEpoch`). The pages the raster drew are counted on the GPU
 * (`VSM_COUNT_CLEARED`, `VSM_COUNT_CLEARED_UNCACHED`) and read back a few frames late, each copy
 * stamped with its frame.
 *
 * A frame is a cause when it can draw pages the image has not shown yet: an invalidation, a light
 * whose maps keep their pages starting uncached or invalidated, the global resolution bias moved by
 * the budget feedback, a raster skipped, a distant light kept stale until its turn in the schedule
 * draws it again. The maps are settled once a count read back from a frame at or after
 * the last cause says no page was drawn.
 *
 * The maps have arrived once a count is read back from a frame at or after the last cause other
 * than an invalidation (`arrivalFrame`): every light drawn uncached, the resolution bias and the
 * raster as the image asks them. A caster that moves invalidates its pages on every image it moves
 * on, so a scene that animates one never settles; it still arrives.
 *
 * A map that keeps no page from one frame to the next (`VsmLightCache.keepsNothing`: the cache off,
 * a sun's first-person clipmap, `shadowPrefilteredDistant`, the forced invalidations) is drawn
 * uncached on every frame, whole, for the image that shows it: neither that draw
 * (`markVirtualShadowRendered`) nor the pages it counts (`VSM_COUNT_CLEARED_UNCACHED`) is a cause,
 * and the maps settle on the other causes alone — else a still view would never be held, its maps
 * drawn again on every frame for nothing. What moves in such a map draws the view by itself: a
 * caster or a light that moves, the camera, an animated material.
 */
export interface VsmSettle {
  /** Last frame that could draw pages not yet shown. */
  causeFrame: number
  /** Last such frame whose cause was not an invalidation (see `vsmArrived`). */
  arrivalFrame: number
  /** Frame of the latest count read back, and the pages it drew of maps drawn cached — those of a
   *  map drawn uncached are its image's own (`landVsmStats`). */
  landedFrame: number
  landedRendered: number
  /** Pages drawn so far, every count read back summed, uncached maps' too: the maps' contents
   *  version. */
  renderedTotal: number
  /** The global resolution bias the last plan used (budget feedback). */
  lodBias: number
  /** Frame of each count copy in flight. */
  readonly stamps: Map<GPUBuffer, number>
  /** The frame of the last `finishVsmFrame`. */
  frame: number
}

export const createVsmSettle = (): VsmSettle => ({
  causeFrame: 0,
  arrivalFrame: 0,
  landedFrame: -1,
  landedRendered: 0,
  renderedTotal: 0,
  lodBias: Number.NaN,
  stamps: new Map(),
  frame: 0,
})

/**
 * Frame `frame`'s plan is done: notes a cause when it invalidated pages (`invalidations` threads),
 * starts or restarts uncached a light whose maps keep their pages (`plan.uncachedDrawn`, read before
 * the raster marked the lights rendered), changes the resolution bias, or skipped its raster — and
 * while a distant light it holds is owed its turn (`plan.distantOwed`): its map stale until the turn
 * draws it, as a caster's invalidated pages are until they are drawn, a cause and no arrival.
 */
export function noteVsmFrame(
  settle: VsmSettle,
  frame: number,
  plan: VsmFramePlan,
  invalidations: number,
  lodBias: number,
  rendered: boolean,
) {
  settle.frame = frame
  const arrival = !rendered || lodBias !== settle.lodBias || plan.uncachedDrawn
  settle.lodBias = lodBias
  if (arrival) settle.arrivalFrame = frame
  if (arrival || invalidations > 0 || plan.distantOwed) settle.causeFrame = frame
  if (plan.overflow || plan.projectionCount === 0) noteNoMapFrame(settle, frame)
}

/** The budget feedback landed and set the resolution bias the next plan reads, `lodBias`
 *  (`VsmCacheManager.readPoolFeedback`): where the last plan used another, a cause and an arrival
 *  until a plan reads it, which that plan notes — else a view held before the feedback of its last
 *  frame landed would stay held at the old bias, the pages it was short of never asked. */
export function noteVsmBias(settle: VsmSettle, lodBias: number) {
  if (lodBias === settle.lodBias) return
  settle.causeFrame = Math.max(settle.causeFrame, settle.frame + 1)
  settle.arrivalFrame = Math.max(settle.arrivalFrame, settle.frame + 1)
}

/** Frame `frame` shadows no light and plans nothing (`shadowQuality` 0 with the set kept): a
 *  frame with no map, whose answer the plan's `noteVsmFrame` gives for a plan with none. */
export function noteVsmIdleFrame(settle: VsmSettle, frame: number) {
  settle.frame = frame
  noteNoMapFrame(settle, frame)
}

/** A frame with no map draws nothing and reads no count: it is its own answer. A copy of an older
 *  frame still in flight lands with an older stamp, which `landVsmStats` ignores. */
function noteNoMapFrame(settle: VsmSettle, frame: number) {
  settle.landedFrame = frame
  settle.landedRendered = 0
}

/** The count copy `staging` of frame `frame` was recorded. */
export const stampVsmStats = (settle: VsmSettle, staging: GPUBuffer, frame: number) =>
  settle.stamps.set(staging, frame)

/** The count copy `staging` landed: `rendered` pages were drawn in its frame for maps drawn cached,
 *  and `uncached` for maps drawn uncached (`VSM_COUNT_CLEARED_UNCACHED`), which only the version
 *  counts — a map that keeps nothing draws on every frame, and a map that keeps its pages draws
 *  them again, counted, the frame its maps turn cached, its uncached frame a cause already. */
export function landVsmStats(
  settle: VsmSettle,
  staging: GPUBuffer,
  rendered: number,
  uncached = 0,
) {
  const frame = settle.stamps.get(staging) ?? -1
  settle.stamps.delete(staging)
  settle.renderedTotal += rendered + uncached
  if (frame < settle.landedFrame) return
  settle.landedFrame = frame
  settle.landedRendered = rendered
}

/** Frames a device without the counters (`countersOn` false) waits after a cause. */
const BLIND_FRAMES = 4

/** True while the maps can still change what the image shows (see `VsmSettle`). */
export function vsmUnsettled(settle: VsmSettle, countersOn: boolean) {
  if (!countersOn) return settle.frame - settle.causeFrame < BLIND_FRAMES
  return settle.landedFrame < settle.causeFrame || settle.landedRendered > 0
}

/** True once the maps have arrived (see `VsmSettle`): drawn as the image asks them, whatever
 *  casters that move still redraw. */
export function vsmArrived(settle: VsmSettle, countersOn: boolean) {
  if (!countersOn) return settle.frame - settle.arrivalFrame >= BLIND_FRAMES
  return settle.landedFrame >= settle.arrivalFrame
}
