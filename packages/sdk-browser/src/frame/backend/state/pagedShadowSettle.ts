import type { PagedShadowFramePlan } from '../../../modules/shadows/engine.ts'
import { VIEW_ROLE } from '../../../diagnostic/why/names.ts'

/**
 * WHETHER THE PAGED SHADOW MAPS HAVE SETTLED, and their contents' version, from their own state:
 * what a capture waits for (`shadowsUnsettled`) and what restarts a still temporal average
 * (`shadowEpoch`). The pages the raster drew are counted on the GPU
 * (`PAGED_SHADOW_COUNT_CLEARED`, `PAGED_SHADOW_COUNT_CLEARED_UNCACHED`) and read back a few frames late, each copy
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
 * A map that keeps no page from one frame to the next (`PagedShadowLightCache.keepsNothing`: the cache off,
 * a sun's first-person clipmap, `shadowPrefilteredDistant`, the forced invalidations) is drawn
 * uncached on every frame, whole, for the image that shows it: neither that draw
 * (`markPagedShadowMapsRendered`) nor the pages it counts (`PAGED_SHADOW_COUNT_CLEARED_UNCACHED`) is a cause,
 * and the maps settle on the other causes alone — else a still view would never be held, its maps
 * drawn again on every frame for nothing. What moves in such a map draws the view by itself: a
 * caster or a light that moves, the camera, an animated material.
 */
export interface PagedShadowSettle {
  /** Last frame that could draw pages not yet shown. */
  causeFrame: number
  /** Last such frame whose cause was not an invalidation (see `pagedShadowArrived`). */
  arrivalFrame: number
  /** Frame of the latest count read back, and the pages it drew of maps drawn cached — those of a
   *  map drawn uncached are its image's own (`landPagedShadowStats`). */
  landedFrame: number
  landedRendered: number
  /** Pages drawn so far, every count read back summed, uncached maps' too: the maps' contents
   *  version. */
  renderedTotal: number
  /** The global resolution bias the last plan used (budget feedback). */
  lodBias: number
  /** Frame of each count copy in flight. */
  readonly stamps: Map<GPUBuffer, number>
  /** The frame of the last `finishPagedShadowFrame`. */
  frame: number
  /** Whether the last frame owed the pages of its see-through surfaces (`PagedShadowFramePlan.layersOwed`): no cause, the maps settle meanwhile. */
  layersOwed: boolean
}

const createPagedShadowSettle = (): PagedShadowSettle => ({
  causeFrame: 0,
  arrivalFrame: 0,
  landedFrame: -1,
  landedRendered: 0,
  renderedTotal: 0,
  lodBias: Number.NaN,
  stamps: new Map(),
  frame: 0,
  layersOwed: false,
})

/**
 * Frame `frame`'s plan is done: notes a cause when it invalidated pages (`invalidations` threads),
 * starts or restarts uncached a light whose maps keep their pages (`plan.uncachedDrawn`, read before
 * the raster marked the lights rendered), changes the resolution bias, or skipped its raster — and
 * while a distant light it holds is owed its turn (`plan.distantOwed`): its map stale until the turn
 * draws it, as a caster's invalidated pages are until they are drawn, a cause and no arrival.
 */
export function notePagedShadowFrame(
  settle: PagedShadowSettle,
  frame: number,
  plan: PagedShadowFramePlan,
  invalidations: number,
  lodBias: number,
  rendered: boolean,
) {
  settle.frame = frame
  settle.layersOwed = plan.layersOwed
  const arrival = !rendered || lodBias !== settle.lodBias || plan.uncachedDrawn
  settle.lodBias = lodBias
  if (arrival) settle.arrivalFrame = frame
  if (arrival || invalidations > 0 || plan.distantOwed) settle.causeFrame = frame
  if (plan.overflow || plan.projectionCount === 0) noteNoMapFrame(settle, frame)
}

/** The budget feedback landed and set the resolution bias the next plan reads, `lodBias`
 *  (`PagedShadowCacheManager.readPoolFeedback`): where the last plan used another, a cause and an arrival
 *  until a plan reads it, which that plan notes — else a view held before the feedback of its last
 *  frame landed would stay held at the old bias, the pages it was short of never asked. */
function notePagedShadowBias(settle: PagedShadowSettle, lodBias: number) {
  if (lodBias === settle.lodBias) return
  settle.causeFrame = Math.max(settle.causeFrame, settle.frame + 1)
  settle.arrivalFrame = Math.max(settle.arrivalFrame, settle.frame + 1)
}

/** Frame `frame` shadows no light and plans nothing (`shadowQuality` 0 with the set kept): a
 *  frame with no map, whose answer the plan's `notePagedShadowFrame` gives for a plan with none. */
function notePagedShadowIdleFrame(settle: PagedShadowSettle, frame: number) {
  settle.frame = frame
  noteNoMapFrame(settle, frame)
}

/** A frame with no map draws nothing and reads no count: it is its own answer. A copy of an older
 *  frame still in flight lands with an older stamp, which `landPagedShadowStats` ignores. */
function noteNoMapFrame(settle: PagedShadowSettle, frame: number) {
  settle.layersOwed = false
  settle.landedFrame = frame
  settle.landedRendered = 0
}

/** The count copy `staging` of frame `frame` was recorded. */
export const stampPagedShadowStats = (
  settle: PagedShadowSettle,
  staging: GPUBuffer,
  frame: number,
) => settle.stamps.set(staging, frame)

/** The count copy `staging` landed: `rendered` pages were drawn in its frame for maps drawn cached,
 *  and `uncached` for maps drawn uncached (`PAGED_SHADOW_COUNT_CLEARED_UNCACHED`), which only the version
 *  counts — a map that keeps nothing draws on every frame, and a map that keeps its pages draws
 *  them again, counted, the frame its maps turn cached, its uncached frame a cause already. */
function landPagedShadowStats(
  settle: PagedShadowSettle,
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

/** True while the maps can still change what the image shows (see `PagedShadowSettle`). */
export function pagedShadowUnsettled(settle: PagedShadowSettle, countersOn: boolean) {
  if (!countersOn) return settle.frame - settle.causeFrame < BLIND_FRAMES
  return settle.landedFrame < settle.causeFrame || settle.landedRendered > 0
}

/** True once the maps have arrived (see `PagedShadowSettle`): drawn as the image asks them, whatever
 *  casters that move still redraw. */
export function pagedShadowArrived(settle: PagedShadowSettle, countersOn: boolean) {
  if (!countersOn) return settle.frame - settle.arrivalFrame >= BLIND_FRAMES
  return settle.landedFrame >= settle.arrivalFrame
}

/**
 * THE SETTLE OF EACH VIEW, by its identity (`WebgpuView.id`): the images of a view read the settle
 * its own plans noted (`current`, of the view `viewOf` names, the one drawn now), never another's. A
 * view that moves, or a capture drawn aside, draws pages for its own image and keeps its own settle
 * unsettled; a view held at rest keeps its own settled — its image is held whole and reads no page
 * until it is drawn again, which asks again what it lacks. What every view's pages follow reaches
 * every settle: the resolution bias the pool's feedback moves (`noteBias`), a frame with no map
 * (`idle`). A count copy lands in the settle of the view whose frame stamped it, and the pages it
 * drew move every settle's version (`renderedTotal`): the maps are one. A view released — a page
 * view removed, a capture done — leaves its settle with its other records (`drop`, at
 * `releaseWebgpuView`), whether a plan ran since or not.
 */
export function createPagedShadowViewSettles(viewOf: () => string) {
  const byView = new Map<string, PagedShadowSettle>()
  return {
    get current() {
      const view = viewOf()
      let settle = byView.get(view)
      if (!settle) byView.set(view, (settle = createPagedShadowSettle()))
      return settle
    },
    land(staging: GPUBuffer, rendered: number, uncached = 0) {
      for (const settle of byView.values())
        if (settle.stamps.has(staging)) landPagedShadowStats(settle, staging, rendered, uncached)
        else settle.renderedTotal += rendered + uncached
    },
    noteBias(lodBias: number) {
      for (const settle of byView.values()) notePagedShadowBias(settle, lodBias)
    },
    idle(frame: number) {
      for (const settle of byView.values()) notePagedShadowIdleFrame(settle, frame)
    },
    /** The settle of the view whose key is `view` let go: the view is released. */
    drop(view: string) {
      byView.delete(view)
    },
  }
}

/** The settles of the views (`createPagedShadowViewSettles`). */
export type PagedShadowViewSettles = ReturnType<typeof createPagedShadowViewSettles>

/** The settle a view's plans note and its images read (`PagedShadowViewSettles`): its own for a view the
 *  page added or a capture drawn aside, whose images no other view reads; the main view's for the
 *  main view and the engine's views drawn for its image — a planar reflection, the marked depth, a
 *  face of the sky meshes' cube —, whose shadows reach the image it shows. */
export const settleKeyOf = ({ role, id }: { readonly role: number; readonly id: string }) =>
  role === VIEW_ROLE.pageView || role === VIEW_ROLE.aside ? id : ''
