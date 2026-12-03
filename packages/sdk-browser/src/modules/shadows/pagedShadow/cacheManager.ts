/**
 * CPU side of the paged shadow map cache: the array-level cache manager, which holds one entry
 * per light (`lightCache.ts`) keyed by its scene id, view and shadow type, and the pool pressure
 * bias fed back from the GPU free page count.
 */
import {
  PAGED_SHADOW_PRESSURE_CALM_FRAMES,
  PAGED_SHADOW_VIEW_SLOTS,
  PAGED_SHADOW_POOL_PAGES,
  PAGED_SHADOW_MAP_UNSEEN,
  PAGED_SHADOW_PRESSURE_RISE,
  PAGED_SHADOW_PRESSURE_FALL,
  PAGED_SHADOW_PRESSURE_MARGIN,
  PAGED_SHADOW_PRESSURE_BIAS_NONE,
  PAGED_SHADOW_PRESSURE_BIAS_STEP,
} from '../../../lighting/shadows/pagedShadow/constants.ts'
import { clamp, clampLowWins } from '../../../../../math/src/scalar/reals.ts'
import {
  PagedShadowLightCache,
  pagedShadowCacheKey,
  type PagedShadowMapType,
} from './lightCache.ts'
import type { PagedShadowMapIds } from './mapIds.ts'
import { PagedShadowWorldWatch } from './distantWorld.ts'
import type { ShadowValues } from '../../../../../sdk-core/src/contracts/shadowOptions.ts'
import {
  PAGED_SHADOW_DEFAULT_SHADOWS,
  type PagedShadowLightMove,
} from '../../../lighting/shadows/pagedShadow/mapSettings.ts'
import { noteFit, noteOverflow, pagedShadowViewAsks, type PagedShadowViewAsks } from './poolAsks.ts'

interface PagedShadowCacheManagerOptions {
  /** Whether the cache is on, default 1. */
  cacheEnabled?: boolean
  /** PoolPages of the pool (the feedback denominator). */
  poolPages?: number
}

/** What a plan reads of a persistent view (`WebgpuView`) to tell whether it asks the pool: whether it
 *  is parked, the main image the page last asked it beside and the main images between its last two
 *  asks (`renderWebgpuView`), none for a view the page never asked. */
type AskedView = {
  readonly id: string
  readonly parked?: boolean
  readonly drawnBeside?: number
  readonly every?: number
}

/** The main images a view's last ask may lag before it counts as no longer asked: twice its
 *  rhythm, one image at least a gap. */
const askedSlack = (view: AskedView) => 2 * Math.max(1, view.every ?? 1)

/** No light removed: what the cache's walk of its maps reads between two removals (`dropRemovedLights`), naming no caller's test. */
const NONE_REMOVED = (_lightId: string) => false

/** A key of a light's entries (`pagedShadowCacheKey`), by its view and shadow type. */
type PagedShadowKeyRow = {
  readonly view: string | undefined
  readonly typeTag: PagedShadowMapType
  readonly key: string
}

/** The array-level cache manager (CPU part). */
export class PagedShadowCacheManager {
  readonly cacheEnabled: boolean
  poolPages: number
  /** The entries by their key (`pagedShadowCacheKey`), written here alone. */
  private readonly byKey = new Map<string, PagedShadowLightCache>()
  readonly entries: ReadonlyMap<string, PagedShadowLightCache> = this.byKey
  /** The entries in the map's order — the order their keys were first set, an entry made again for its key in its place —, walked by
   *  index at each frame: a walk of the map makes its iterator. */
  private readonly list: PagedShadowLightCache[] = []
  readonly entryList: readonly PagedShadowLightCache[] = this.list
  /** Each light's keys by view and shadow type, worked once (`keyOf`): a key made at each frame's ask is a new string. Gone with the
   *  light (`dropRemovedLights`), a view's with the view (`dropView`). */
  private readonly keys = new Map<string, PagedShadowKeyRow[]>()
  /** The view's shadow settings the cache reads (the ages, the dynamic resolution's limits), set each frame. */
  shadows: ShadowValues = PAGED_SHADOW_DEFAULT_SHADOWS
  /** The scene frame each light last moved at and the pose it was last asked at, by its id
   *  (`pagedShadowLightPose`): the light's, not its entries', which are dropped and made again as it
   *  leaves and comes back into view; gone with the light (`dropRemovedLights`). */
  readonly lightMoves = new Map<string, PagedShadowLightMove>()
  /** The scene frame each view's plan last gave the distant lights' turns in (`giveDistantTurns`),
   *  by the view's name; gone with the view. */
  private readonly turnsGiven = new Map<string, number>()
  /** What the distant lights' maps are drawn from, and the plan it last changed for: a turn draws
   *  a light again only where it changed since (`PagedShadowWorldWatch`). */
  readonly world = new PagedShadowWorldWatch()
  /** The pool pressure bias. */
  pressureBias = 0
  private lastFrameOverBudget = 0
  /** What the pool's feedback last said of each view's asks (`PagedShadowViewAsks`), by the view's name:
   *  the main view's (`''`) made with the cache, another's at its first frame (`beginFrame`), gone
   *  with it (`dropView`). */
  private readonly asked = new Map<string, PagedShadowViewAsks>([['', pagedShadowViewAsks()]])
  /** The scene frame number of the frame being set up. */
  frameStamp = 0
  /** Previous frame's map count; null = no cache data. */
  prevFrame: { mapCount: number; sunBase: number } | null = null
  /** The views drawn, in the order they were first set up, each with whether the cache holds what
   *  the frame it last kept drew (`restart` holds the rule). Views drawn in turn (`world.addView`)
   *  each keep their suns' clipmaps, centred on their own eyes, and share the local lights' maps and
   *  the pool: another view's frame holds none of a view's own clipmaps. Their names in that order,
   *  walked by index (`viewOrder`). */
  private readonly views = new Map<string, boolean>()
  private readonly viewOrder: string[] = []
  /** The previous frame's record (`prevFrame`), written again by each frame that keeps one. */
  private readonly kept = { mapCount: 0, sunBase: 0 }
  /** What a walk of a map reads (`dropRemovedLights`, `fallAim`): the walk is a method handed the cache, no closure. */
  private removing: (lightId: string) => boolean = NONE_REMOVED
  private aim = 0
  /** The view of the frame being set up (`beginFrame`), which its end keeps (`keepFrameForNext`);
   *  none before the first, nor once a restart dropped what that frame drew (`restart`). */
  private frameView: string | undefined
  constructor(options: PagedShadowCacheManagerOptions = {}) {
    this.cacheEnabled = options.cacheEnabled ?? true
    this.poolPages = options.poolPages ?? PAGED_SHADOW_POOL_PAGES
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
    this.noteView(view, false)
    if (!this.asked.has(view)) this.asked.set(view, pagedShadowViewAsks())
    const list = this.list
    for (let i = 0; i < list.length; i++) list[i].seenThisFrame = false
  }

  /** `view` noted kept or not, in the views' order where it is new. */
  private noteView(view: string, kept: boolean) {
    if (!this.views.has(view)) this.viewOrder.push(view)
    else if (!kept) return
    this.views.set(view, kept)
  }

  /** The place of `view` among the views drawn, in the order they were first set up (`beginFrame`),
   *  0 for the main view and for the maps all views share; the most views whose cache state a map
   *  reads is `PAGED_SHADOW_VIEW_SLOTS`. */
  viewSlotOf(view: string | undefined) {
    if (view === undefined) return 0
    const slot = this.viewOrder.indexOf(view)
    return slot < 0 ? 0 : Math.min(slot, PAGED_SHADOW_VIEW_SLOTS - 1)
  }

  /** The views drawn, at most `PAGED_SHADOW_VIEW_SLOTS`. */
  get viewCount() {
    return clampLowWins(this.views.size, 1, PAGED_SHADOW_VIEW_SLOTS)
  }

  /** Finds or creates a light's cache entry: `view`'s own (`''` the main one's), or, with none,
   *  the one every view shares; a sun's first-person clipmap (`typeTag` 1) apart from its regular
   *  one, both under the light's own id. A view's own regular entry made anew — its first, one aged
   *  out while other views drew, its level count changed, a sun come in — is drawn from nothing: the
   *  frame fills, the view kept again by its end (`restart`'s rule). A first-person clipmap made anew
   *  fills nothing: it keeps no page, drawn whole on every frame (`pagedShadowFirstPersonClipmapConfig`). */
  lightEntryFor(lightId: string, mapCount: number, view?: string, typeTag: PagedShadowMapType = 0) {
    const key = this.keyOf(lightId, view, typeTag)
    const held = this.byKey.get(key)
    // Level count changed: dropped and recreated, in its place.
    let entry = held && held.mapCaches.length === mapCount ? held : undefined
    if (!entry) {
      this.byKey.set(key, (entry = new PagedShadowLightCache(lightId, mapCount, view, typeTag)))
      if (held) this.list[this.list.indexOf(held)] = entry
      else this.list.push(entry)
      if (view !== undefined && typeTag === 0 && this.views.has(view)) this.views.set(view, false)
    }
    entry.seenThisFrame = true
    entry.lastSeenFrame = this.frameStamp
    return entry
  }

  /** The key of `lightId`'s entry of `view` and `typeTag` (`pagedShadowCacheKey`), worked at its first ask. */
  private keyOf(lightId: string, view: string | undefined, typeTag: PagedShadowMapType) {
    let rows = this.keys.get(lightId)
    if (!rows) this.keys.set(lightId, (rows = []))
    for (let i = 0; i < rows.length; i++)
      if (rows[i].view === view && rows[i].typeTag === typeTag) return rows[i].key
    const key = pagedShadowCacheKey(lightId, view, typeTag)
    rows.push({ view, typeTag, key })
    return key
  }

  /** `entry` gone from the map, by the key it holds (`PagedShadowLightCache.key`, the one it was set under); its walk drops it from the list,
   *  the others kept in their order. */
  private dropEntry(entry: PagedShadowLightCache) {
    this.byKey.delete(entry.key)
  }

  /** The views of `views` that ask the pool nothing for now: parked (`WebgpuView.parked`: a planar
   *  reflection out of view, the marked depth no object asks), or no longer asked by the page — a
   *  persistent view whose last ask (`drawnBeside`, stamped drawn or held) lags the main images
   *  (`mainImages`) by more than twice its own rhythm (`every`, one at least: a view asked twice in
   *  an image has a rhythm of none): a viewport hidden, a panel closed, within a bounded run of
   *  images. A view asked and held at rest is asked still, and one whose asks are uneven — throttled
   *  by time, its gaps 3, 3, 4 — stays within the slack. What their feedback said of their asks goes,
   *  made anew at their next plan (`beginFrame`), and a feedback of theirs landing meanwhile moves
   *  nothing. Read at each plan; their entries stay, kept as any view's. */
  followParked(views: readonly AskedView[], mainImages: number) {
    for (let i = 0; i < views.length; i++) {
      const view = views[i]
      if (view.parked || mainImages - (view.drawnBeside ?? mainImages) > askedSlack(view))
        this.asked.delete(view.id)
    }
  }

  /** `view` is no longer drawn: its entries go, their pages freed as any unreferenced map's, and
   *  what the pool's feedback said of its asks, a feedback of it landing later moving nothing. */
  dropView(view: string) {
    const list = this.list
    let kept = 0
    for (let i = 0; i < list.length; i++)
      if (list[i].view === view) this.dropEntry(list[i])
      else list[kept++] = list[i]
    list.length = kept
    for (const rows of this.keys.values())
      for (let i = rows.length - 1; i >= 0; i--) if (rows[i].view === view) rows.splice(i, 1)
    if (this.views.delete(view)) this.viewOrder.splice(this.viewOrder.indexOf(view), 1)
    this.asked.delete(view)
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
  claimUnseenLights(ids: PagedShadowMapIds) {
    const list = this.list
    for (let i = 0; i < list.length; i++) {
      const entry = list[i]
      if (
        !entry.seenThisFrame &&
        ((this.frameStamp - entry.lastSeenFrame) | 0) <=
          this.shadows.shadowCacheMaxLightAgeSinceLastRequest
      )
        ids.claim(entry, 'unreferenced')
    }
  }

  /** The frame's plan is kept: the entries that claimed no id aged out and go, every other moves to the
   *  id it claimed (`PagedShadowMapIds.claim`), an entry no light referenced as the inactive map it is, and each
   *  map that had an id leaves its next-map data under it. */
  commitIds(ids: PagedShadowMapIds) {
    const list = this.list
    let kept = 0
    for (let i = 0; i < list.length; i++)
      if (ids.holds(list[i])) list[kept++] = list[i]
      else this.dropEntry(list[i])
    if (list.length !== kept) list.length = kept
    for (let i = 0; i < ids.claimCount; i++) {
      const { id, unreferenced } = ids.claims[i],
        entry = ids.claims[i].entry!
      entry.moveToMapId(id)
      if (unreferenced)
        for (let index = 0; index < entry.mapCaches.length; index++) {
          const map = entry.mapCaches[index]
          map.update(entry)
          map.projectionData.flags = (map.projectionData.flags | PAGED_SHADOW_MAP_UNSEEN) >>> 0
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
    const list = this.list
    for (let i = 0; i < list.length; i++)
      if (list[i].seenThisFrame && list[i].clipmap) list[i].invalidate()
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
    const kept = this.kept
    kept.mapCount = frame.mapCount
    kept.sunBase = frame.sunBase
    this.prevFrame = this.cacheEnabled ? kept : null
    const view = this.frameView
    if (view === undefined) return
    if (drew) this.noteView(view, true)
    else this.restart(view)
  }

  /** Invalidates: drops the previous frame's buffers and has every light drawn uncached again
   *  (all pages become uncached), every view restarted with them (`restart`); the entries and their
   *  ids stand. */
  invalidate() {
    this.prevFrame = null
    const list = this.list
    for (let i = 0; i < list.length; i++) list[i].invalidate()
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
    const order = this.viewOrder
    for (let i = 0; i < order.length; i++)
      if (view === undefined || order[i] === view) this.views.set(order[i], false)
    if (view === undefined || view === this.frameView) this.frameView = undefined
  }

  /** Processes the removed lights: entries of removed lights go (their ids may be reused), and
   *  the frame they moved at and the pose they were at. */
  dropRemovedLights(isRemoved: (lightId: string) => boolean) {
    const list = this.list
    let kept = 0
    for (let i = 0; i < list.length; i++)
      if (isRemoved(list[i].lightId)) this.dropEntry(list[i])
      else list[kept++] = list[i]
    if (list.length !== kept) list.length = kept
    this.removing = isRemoved
    this.lightMoves.forEach(this.dropMoveIfRemoved, this)
    this.keys.forEach(this.dropKeysIfRemoved, this)
    this.removing = NONE_REMOVED
  }

  /** A removed light's move and keys gone (`dropRemovedLights`, `removing`): walks of maps handed the cache. */
  private dropMoveIfRemoved(_move: PagedShadowLightMove, lightId: string) {
    if (this.removing(lightId)) this.lightMoves.delete(lightId)
  }
  private dropKeysIfRemoved(_rows: PagedShadowKeyRow[], lightId: string) {
    if (this.removing(lightId)) this.keys.delete(lightId)
  }

  /** Free AVAILABLE pages of the last status message read back (diagnostics). */
  lastFreePages = 0

  /**
   * The page-management status feedback handler: `freePages` is the GPU's last free pool page
   * count (negative on overflow) of a frame of `view` (`beginFrame`'s name: `WebgpuView.id`),
   * `lastPressureBias` the bias that frame used. Returns the new global bias, read by the next
   * frame's setup and uniforms. A view released before its feedback landed asks nothing any more:
   * that feedback moves nothing.
   *
   * A band, kept per view (`PagedShadowViewAsks`: each plan's feedback measures that view's own asks), so
   * that views whose asks sit at the load never sway across it, each move drawing every view again:
   * the bias rises while a view's plan asks past the pool's load, toward the bias where its asks take
   * a margin under it (`fit`, `PAGED_SHADOW_PRESSURE_MARGIN`), never lower; it falls, after the calm frames,
   * toward the coarsest of the views' needs (`PagedShadowViewAsks.need`): the pool is shared, the bias
   * serves the view that needs it most. A view's record lives as long as the view, refilled by its
   * own feedbacks alone, whatever other views plan: a view held at rest keeps its need until it is
   * drawn again or released (`dropView`), and no page age reads into it; a view parked, or one the
   * page no longer asks, asks the pool nothing and holds no need until it plans again
   * (`followParked`). A view whose last overflow
   * holds needs the bias that overflow raised the bias to, where it rested, until it asks a margin
   * less than measured before at one bias (`noteFit`); any other its target. So a view inside its
   * band bounds the fall where it rested, and stops none above it: another view's rise taken back,
   * the bias returns there. A demand that does not move settles at the coarser bias and stays; one
   * that moves starts one run of moves, which ends: each move is a quantum at least or lands on its
   * target (`stepToward`, `PAGED_SHADOW_PRESSURE_BIAS_STEP`), a target within a quantum of the bias is taken
   * silently, and a bias under `PAGED_SHADOW_PRESSURE_BIAS_NONE` is 0. Only a move raises a cause in the
   * views' settles (`notePagedShadowBias`, `notePagedShadowFrame` compare the bias returned here), so a fall from a
   * bias `b` wakes every view at most ⌊16 b⌋ + 1 times — 33 from the default limit of two levels.
   * A still view draws one image per move where its count lands before the next move, and at most
   * the frames a count takes to land more per move otherwise; then it rests.
   */
  readPoolFeedback(freePages: number, lastPressureBias: number, view = '') {
    this.lastFreePages = freePages
    const load = Math.fround(this.shadows.shadowDynamicResolutionMaxPagePoolLoadFactor)
    const asks = this.asked.get(view)
    // A load of 0 turns the dynamic resolution off: the bias stays where it is, held to its limit.
    if (load > 0 && asks) this.followAsks(asks, freePages, lastPressureBias, load)
    this.pressureBias = this.withinLimit(this.pressureBias)
    return this.pressureBias
  }

  /** `bias` held to the limit (`shadowDynamicResolutionMaxResolutionLodBias`), and none under
   *  `PAGED_SHADOW_PRESSURE_BIAS_NONE`. */
  private withinLimit(bias: number) {
    const held = clamp(bias, 0, this.shadows.shadowDynamicResolutionMaxResolutionLodBias)
    return held < PAGED_SHADOW_PRESSURE_BIAS_NONE ? 0 : held
  }

  /** One view's feedback (`readPoolFeedback`), of a frame drawn at `bias`: its record refilled,
   *  then the rise its overflow asks or the fall the views' needs leave room for. */
  private followAsks(asks: PagedShadowViewAsks, freePages: number, bias: number, load: number) {
    const frameStamp = this.frameStamp >>> 0
    // The bias as the frame's uniforms held it, f32: what its record is compared at.
    const drawn = Math.fround(bias)
    const currentAllocation = Math.fround(1 - Math.fround(freePages / this.poolPages))
    const fit = Math.fround(load * (1 - PAGED_SHADOW_PRESSURE_MARGIN))
    const allocationRatio = Math.fround(currentAllocation / fit)
    const targetBias = Math.fround(Math.max(0, bias + Math.log2(allocationRatio)))
    if (currentAllocation > load) {
      this.lastFrameOverBudget = frameStamp
      // A frame drawn before another view's rise landed may aim under the bias already.
      if (targetBias > this.pressureBias)
        this.pressureBias = this.withinLimit(
          stepToward(this.pressureBias, targetBias, PAGED_SHADOW_PRESSURE_RISE),
        )
      const need = Math.fround(Math.min(this.pressureBias, targetBias))
      noteOverflow(asks, currentAllocation, drawn, need)
      return
    }
    noteFit(asks, currentAllocation, drawn, targetBias)
    if ((frameStamp - this.lastFrameOverBudget) >>> 0 <= PAGED_SHADOW_PRESSURE_CALM_FRAMES) return
    const aim = this.fallAim()
    if (aim < this.pressureBias)
      this.pressureBias = stepToward(this.pressureBias, aim, PAGED_SHADOW_PRESSURE_FALL)
  }

  /** The bias a fall aims at: the coarsest of the views' needs, 0 with none. */
  private fallAim() {
    this.aim = 0
    this.asked.forEach(this.raiseAim, this)
    return this.aim
  }
  private raiseAim(asks: PagedShadowViewAsks) {
    this.aim = Math.max(this.aim, asks.need)
  }
}

/** `from` moved `share` of the way to `to` as a float lerp does, a rounding at each of the three
 *  operations — by a quantum at least (`PAGED_SHADOW_PRESSURE_BIAS_STEP`), and onto `to` once within a
 *  quantum of it. Where `from` lies within a quantum of `to` already it stays, but for a `to` of 0,
 *  which it takes: no move is under a quantum but the one that lands on none. */
function stepToward(from: number, to: number, share: number) {
  if (Math.abs(to - from) <= PAGED_SHADOW_PRESSURE_BIAS_STEP && to !== 0) return from
  let next = Math.fround(from + Math.fround(share * Math.fround(to - from)))
  if (Math.abs(next - from) < PAGED_SHADOW_PRESSURE_BIAS_STEP)
    next = Math.fround(from + Math.sign(to - from) * PAGED_SHADOW_PRESSURE_BIAS_STEP)
  return Math.abs(to - next) <= PAGED_SHADOW_PRESSURE_BIAS_STEP ? to : next
}
