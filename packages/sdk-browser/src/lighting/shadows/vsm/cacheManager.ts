/**
 * CPU side of the virtual shadow map cache: the array-level cache manager, which holds one entry
 * per light (`lightCache.ts`) keyed by its scene id, view and shadow type, and the pool pressure
 * bias fed back from the GPU free page count.
 */
import {
  VSM_PRESSURE_CALM_FRAMES,
  VSM_VIEW_SLOTS,
  VSM_POOL_PAGES,
  VSM_MAP_UNSEEN,
  VSM_PRESSURE_RISE,
  VSM_PRESSURE_FALL,
  VSM_PRESSURE_MARGIN,
} from './constants.ts'
import { clamp, clampLowWins } from '../../../../../math/src/scalar/reals.ts'
import { VsmLightCache, vsmCacheKey, type VsmShadowType } from './lightCache.ts'
import type { VsmMapIds } from './mapIds.ts'
import { VsmWorldWatch } from './distantWorld.ts'
import type { ShadowValues } from '../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { VSM_DEFAULT_SHADOWS, type VsmLightMove } from './mapSettings.ts'

interface VsmCacheManagerOptions {
  /** Whether the cache is on, default 1. */
  cacheEnabled?: boolean
  /** PoolPages of the pool (the feedback denominator). */
  poolPages?: number
}

/** The array-level cache manager (CPU part). */
export class VsmCacheManager {
  readonly cacheEnabled: boolean
  poolPages: number
  readonly entries = new Map<string, VsmLightCache>()
  /** The view's shadow settings the cache reads (the ages, the dynamic resolution's limits), set each frame. */
  shadows: ShadowValues = VSM_DEFAULT_SHADOWS
  /** The scene frame each light last moved at and the pose it was last asked at, by its id
   *  (`vsmLightPose`): the light's, not its entries', which are dropped and made again as it
   *  leaves and comes back into view; gone with the light (`dropRemovedLights`). */
  readonly lightMoves = new Map<string, VsmLightMove>()
  /** The scene frame each view's plan last gave the distant lights' turns in (`giveDistantTurns`),
   *  by the view's name; gone with the view. */
  private readonly turnsGiven = new Map<string, number>()
  /** What the distant lights' maps are drawn from, and the plan it last changed for: a turn draws
   *  a light again only where it changed since (`VsmWorldWatch`). */
  readonly world = new VsmWorldWatch()
  /** The pool pressure bias. */
  pressureBias = 0
  private lastFrameOverBudget = 0
  /** The last feedback over the load: the bias its frame was drawn at and the share of the pool the
   *  views asked there; and the share first measured at the bias the frames are drawn at since
   *  (`asksLess`). Forgotten once the views ask a margin less. */
  private edge: { bias: number; share: number; laterBias: number; later: number } | undefined
  /** The scene frame number of the frame being set up. */
  frameStamp = 0
  /** Previous frame's map count; null = no cache data. */
  prevFrame: { mapCount: number; sunBase: number } | null = null
  /** The views drawn, in the order they were first set up, each with whether the cache holds what
   *  the frame it last kept drew (`restart` holds the rule). Views drawn in turn (`world.addView`)
   *  each keep their suns' clipmaps, centred on their own eyes, and share the local lights' maps and
   *  the pool: another view's frame holds none of a view's own clipmaps. */
  private readonly views = new Map<string, boolean>()
  /** The view of the frame being set up (`beginFrame`), which its end keeps (`keepFrameForNext`);
   *  none before the first, nor once a restart dropped what that frame drew (`restart`). */
  private frameView: string | undefined
  constructor(options: VsmCacheManagerOptions = {}) {
    this.cacheEnabled = options.cacheEnabled ?? true
    this.poolPages = options.poolPages ?? VSM_POOL_PAGES
  }

  /** Whether the cache holds a previous frame's maps; with `view`, whether it holds what that view's
   *  last kept frame drew — its suns' clipmaps in the pool —, where a view whose first frame is set
   *  up after another's holds none (`views`, `restart`). */
  hasPreviousFrame(view?: string) {
    return (
      this.cacheEnabled &&
      this.prevFrame !== null &&
      (view === undefined || this.views.get(view) === true)
    )
  }

  /** The invalidations run only over a previous frame's maps: cache data and slots. */
  acceptsInvalidations() {
    return this.hasPreviousFrame() && (this.prevFrame?.mapCount ?? 0) > 0
  }

  /** Frame `frameStamp` is set up, for `view` (`''` the main one): no entry is referenced yet. Every
   *  entry ages by this one counter, whatever view drew it. */
  beginFrame(frameStamp: number, view = '') {
    this.frameStamp = frameStamp
    this.frameView = view
    if (!this.views.has(view)) this.views.set(view, false)
    for (const entry of this.entries.values()) entry.seenThisFrame = false
  }

  /** The place of `view` among the views drawn, in the order they were first set up (`beginFrame`),
   *  0 for the main view and for the maps all views share; the most views whose cache state a map
   *  reads is `VSM_VIEW_SLOTS`. */
  viewSlotOf(view: string | undefined) {
    if (view === undefined) return 0
    let slot = 0
    for (const seen of this.views.keys()) {
      if (seen === view) return Math.min(slot, VSM_VIEW_SLOTS - 1)
      slot++
    }
    return 0
  }

  /** The views drawn, at most `VSM_VIEW_SLOTS`. */
  get viewCount() {
    return clampLowWins(this.views.size, 1, VSM_VIEW_SLOTS)
  }

  /** Finds or creates a light's cache entry: `view`'s own (`''` the main one's), or, with none,
   *  the one every view shares; a sun's first-person clipmap (`typeTag` 1) apart from its regular
   *  one, both under the light's own id. A view's own regular entry made anew — its first, one aged
   *  out while other views drew, its level count changed, a sun come in — is drawn from nothing: the
   *  frame fills, the view kept again by its end (`restart`'s rule). A first-person clipmap made anew
   *  fills nothing: it keeps no page, drawn whole on every frame (`vsmFirstPersonClipmapConfig`). */
  lightEntryFor(lightId: string, mapCount: number, view?: string, typeTag: VsmShadowType = 0) {
    const key = vsmCacheKey(lightId, view, typeTag)
    let entry = this.entries.get(key)
    // Level count changed: dropped and recreated.
    if (entry && entry.mapCaches.length !== mapCount) entry = undefined
    if (!entry) {
      this.entries.set(key, (entry = new VsmLightCache(lightId, mapCount, view, typeTag)))
      if (view !== undefined && typeTag === 0 && this.views.has(view)) this.views.set(view, false)
    }
    entry.seenThisFrame = true
    entry.lastSeenFrame = this.frameStamp
    return entry
  }

  /** `view` is no longer drawn: its entries go, their pages freed as any unreferenced map's. */
  dropView(view: string) {
    for (const [key, entry] of this.entries) if (entry.view === view) this.entries.delete(key)
    this.views.delete(view)
    this.turnsGiven.delete(view)
    this.world.dropView(view)
  }

  /** Whether the plan of `view` gives the distant lights' turns in the scene frame `sceneFrame`:
   *  its first plan in it does, and takes them (`giveDistantTurns`); another of the same view in the
   *  same scene frame does not. */
  takeTurns(view: string, sceneFrame: number) {
    if (this.turnsGiven.get(view) === sceneFrame) return false
    this.turnsGiven.set(view, sceneFrame)
    return true
  }

  /** Claims ids for the entries no light referenced this frame, which keep their pages until they age
   *  out (`shadowCacheMaxLightAgeSinceLastRequest` frames since a light last asked them). */
  claimUnseenLights(ids: VsmMapIds) {
    for (const entry of this.entries.values())
      if (
        !entry.seenThisFrame &&
        ((this.frameStamp - entry.lastSeenFrame) | 0) <=
          this.shadows.shadowCacheMaxLightAgeSinceLastRequest
      )
        ids.claim(entry, 'unreferenced')
  }

  /** The frame's plan is kept: the entries that claimed no id aged out and go, every other moves to the
   *  id it claimed (`VsmMapIds.claim`), an entry no light referenced as the inactive map it is, and each
   *  map that had an id leaves its next-map data under it. */
  commitIds(ids: VsmMapIds) {
    for (const [key, entry] of this.entries) if (!ids.holds(entry)) this.entries.delete(key)
    for (let i = 0; i < ids.claimCount; i++) {
      const { entry, id, unreferenced } = ids.claims[i]
      entry.moveToMapId(id)
      if (unreferenced)
        for (const map of entry.mapCaches) {
          map.update(entry)
          map.projectionData.flags = (map.projectionData.flags | VSM_MAP_UNSEEN) >>> 0
        }
      const prevId = entry.prevMapId
      if (prevId < 0) continue
      for (let index = 0; index < entry.mapCaches.length; index++) {
        const map = entry.mapCaches[index]
        map.nextMaps.nextMapId = id + index
        ids.writeNextMap(prevId + index, map.nextMaps)
      }
    }
  }

  /** The frame was planned but not run, its plan dropped. The ids stand (they move at `commitIds`); the
   *  setup of a sun's clipmap moved its panned origin, which the pages the GPU holds, those of the last
   *  frame run, were drawn without: those clipmaps draw afresh, the frame's view restarted with them
   *  (`restart`). A local light's setup keeps nothing of the kind, its changes (`updateLocal`)
   *  invalidate for good. */
  dropFrame() {
    for (const entry of this.entries.values())
      if (entry.seenThisFrame && entry.clipmap) entry.invalidate()
    if (this.frameView !== undefined) this.restart(this.frameView)
  }

  /**
   * Extracts the frame data (CPU part): a frame that allocated shadow data replaces the previous
   * frame's (`frame`), a frame without (`null`) keeps it. The frame's view (`beginFrame`) holds a
   * frame of its own from then on where the frame `drew` its pages; a skipped raster drew none of
   * them (`restart`).
   */
  keepFrameForNext(frame: { mapCount: number; sunBase: number } | null, drew = true) {
    if (!frame) return
    this.prevFrame = this.cacheEnabled ? { ...frame } : null
    const view = this.frameView
    if (view === undefined) return
    if (drew) this.views.set(view, true)
    else this.restart(view)
  }

  /** Invalidates: drops the previous frame's buffers and has every light drawn uncached again
   *  (all pages become uncached), every view restarted with them (`restart`); the entries and their
   *  ids stand. */
  invalidate() {
    this.prevFrame = null
    for (const entry of this.entries.values()) entry.invalidate()
    this.restart()
  }

  /**
   * THE RULE OF A KEPT VIEW: a view is kept — its next frame no fill (`hasPreviousFrame`) — only
   * while the cache holds what the frame it last kept drew. A view starts unkept (`beginFrame`) and
   * is kept by the end of a frame of it that drew (`keepFrameForNext`); whatever drops what it drew
   * unkeeps it here, and the frame of it already set up keeps nothing at its end: the whole cache
   * restarted (`invalidate`, every view — a setting of the pages, a descent budget raised inside a
   * frame, a frame that shadowed nothing, an image or a frame end dropped), or `view`'s frame whose
   * pages were planned and never drawn (a skipped raster, a plan dropped: `dropFrame`). Its next
   * frame draws its maps from nothing: a fill, cut in parts as a first image is (`shadowsFill`). A
   * view's own regular entry made anew in its plan unkeeps it too (`lightEntryFor`), that frame
   * drawing it and keeping it; its first-person clipmap, drawn whole on every frame, does not. The local lights' maps drawn again alone — a lamp moved or come into view, its
   * turn in the schedule — are no view's fill, as a sun that turns is not.
   */
  private restart(view?: string) {
    for (const seen of this.views.keys())
      if (view === undefined || seen === view) this.views.set(seen, false)
    if (view === undefined || view === this.frameView) this.frameView = undefined
  }

  /** Processes the removed lights: entries of removed lights go (their ids may be reused), and
   *  the frame they moved at and the pose they were at. */
  dropRemovedLights(isRemoved: (lightId: string) => boolean) {
    for (const [key, entry] of this.entries) if (isRemoved(entry.lightId)) this.entries.delete(key)
    for (const lightId of this.lightMoves.keys())
      if (isRemoved(lightId)) this.lightMoves.delete(lightId)
  }

  /** Free AVAILABLE pages of the last status message read back (diagnostics). */
  lastFreePages = 0

  /**
   * The page-management status feedback handler: `freePages` is the
   * GPU's last free physical page count (negative on overflow), `lastPressureBias` the bias that
   * frame used. Returns the new global bias, read by the next frame's setup and uniforms.
   *
   * A band, so that views whose asks sit at the load never sway across it, each move drawing every
   * view again: the bias rises while the pool is past its load, toward the bias where the asks take
   * a margin under it (`fit`, `VSM_PRESSURE_MARGIN`); it falls, after the calm frames, only while
   * they take less than `fit` and ask a margin less than when the pool last overflowed, measured at
   * one bias (`asksLess`). Between the two it holds. A demand that does not move settles at the
   * coarser bias and stays; one that moves moves the bias once more.
   */
  readPoolFeedback(freePages: number, lastPressureBias: number) {
    this.lastFreePages = freePages
    const load = Math.fround(this.shadows.shadowDynamicResolutionMaxPagePoolLoadFactor)
    const frameStamp = this.frameStamp >>> 0
    // A load of 0 turns the dynamic resolution off: the bias stays where it is, held to its limit.
    if (load > 0) {
      const currentAllocation = Math.fround(1 - Math.fround(freePages / this.poolPages))
      const fit = Math.fround(load * (1 - VSM_PRESSURE_MARGIN))
      const allocationRatio = Math.fround(currentAllocation / fit)
      const targetBias = Math.fround(Math.max(0, lastPressureBias + Math.log2(allocationRatio)))
      if (currentAllocation > load) {
        this.lastFrameOverBudget = frameStamp
        this.edge = { bias: lastPressureBias, share: currentAllocation, laterBias: NaN, later: 0 }
        this.pressureBias = approach(this.pressureBias, targetBias, VSM_PRESSURE_RISE)
      } else if (
        this.asksLess(currentAllocation, lastPressureBias) &&
        currentAllocation < fit &&
        (frameStamp - this.lastFrameOverBudget) >>> 0 > VSM_PRESSURE_CALM_FRAMES
      )
        this.pressureBias = approach(this.pressureBias, targetBias, VSM_PRESSURE_FALL)
    }
    this.pressureBias = clamp(
      this.pressureBias,
      0,
      this.shadows.shadowDynamicResolutionMaxResolutionLodBias,
    )
    return this.pressureBias
  }

  /** Whether the views, drawn at `bias`, ask the share `share` of the pool, a margin less than when
   *  it last overflowed — none did, or the asks moved: a real change. Two shares measured at one
   *  bias are compared, never one carried to another by a model: the overflow's own at its bias,
   *  else the first measured at this bias since it. A real change forgets the overflow. */
  private asksLess(share: number, bias: number) {
    const edge = this.edge
    if (!edge) return true
    if (bias !== edge.bias && bias !== edge.laterBias) {
      edge.laterBias = bias
      edge.later = share
    }
    const was = bias === edge.bias ? edge.share : edge.later
    if (share > Math.fround(was * (1 - VSM_PRESSURE_MARGIN))) return false
    this.edge = undefined
    return true
  }
}

/** `from` moved `share` of the way to `to` as a float lerp does: a rounding at each of the three
 *  operations, so the step stalls on a subnormal above 0 when it stops moving the value. */
function approach(from: number, to: number, share: number) {
  return Math.fround(from + Math.fround(share * Math.fround(to - from)))
}
