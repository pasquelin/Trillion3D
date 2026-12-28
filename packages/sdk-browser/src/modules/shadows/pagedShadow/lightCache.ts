/**
 * THE SHADOW MAPS' CACHE ENTRIES, CPU SIDE (`cacheManager.ts` holds them): one entry a light — a
 * sun's clipmap, centred on the eye, one per view, a local light's maps, which every view shares —,
 * each with one entry per shadow map (clipmap levels, 6 cube faces or 1 spot map) carrying the
 * cached projection data, the clipmap panning / depth range state and the next-map data the page
 * management uses to carry pages from the previous frame's ids to this frame's.
 *
 * Units: the clipmap's depth state (`depthCentre`, `depthRadius`) is kept in centimetres, the units
 * of the clipmap's level arithmetic (`clipmap.ts`); the projection data handed to the GPU is in
 * metres (see `clipmap.ts`).
 */
import {
  PAGED_SHADOW_SUN_DEPTH_KEEP,
  PAGED_SHADOW_NEXT_KEEPS_PAGES,
} from '../../../lighting/shadows/pagedShadow/constants.ts'
import { copyInto, sameValues } from '../../../../../math/src/matrix/matrixElements.ts'
import {
  LIGHT_SHADOW_FIELDS,
  type LightShadow,
} from '../../../../../sdk-core/src/contracts/lightShadowOptions.ts'
import {
  pagedShadowDefaultProjectionData,
  type PagedShadowProjectionDataValues,
} from '../../../lighting/shadows/pagedShadow/projection/projectionData.ts'
import type { PagedShadowClipmap } from './clipmap.ts'
import type { PagedShadowLocalLightSetup } from './localLight.ts'
import { moveOcclusionView, occlusionViewOf } from './occlusion/occlusionView.ts'

/** The next-frame map data, 16 bytes on the GPU (`PagedShadowNextMap`). */
export interface PagedShadowNextMap {
  flags: number
  nextMapId: number
  pageShift: [number, number]
}

/** A clipmap level's cache state, centimetres. */
interface PagedShadowLevelCache {
  levelPageOrigin: [number, number]
  depthCentre: number
  depthRadius: number
  /** The level's world-position-offset threshold (metres squared) when its pages were last drawn
   *  afresh. */
  wpoThreshold: number
}

/** What a clipmap level asks of its cache entry (`PagedShadowMapCache.updateLevel`), centimetres: the level's cell in the pages' grid, its radius,
 *  the depth it is centred at and the depth radius it holds, its world-position-offset threshold and whether a change of it draws the
 *  pages again. Written by the asker before it asks. */
export interface PagedShadowLevelAsk {
  readonly pageOrigin: readonly [number, number]
  readonly radius: number
  readonly depthCentre: number
  readonly depthRadius: number
  readonly wpoThreshold: number
  readonly wpoInvalidates: boolean
}

/** A level's ask to write (`PagedShadowLevelAsk`). */
export const createLevelAsk = (): {
  -readonly [K in keyof PagedShadowLevelAsk]: PagedShadowLevelAsk[K]
} => ({
  pageOrigin: [0, 0],
  radius: 0,
  depthCentre: 0,
  depthRadius: 0,
  wpoThreshold: 0,
  wpoInvalidates: false,
})

/** One shadow map's cache entry (clipmap level, cube face or spot map). */
export class PagedShadowMapCache {
  nextMaps: PagedShadowNextMap = { flags: 0, nextMapId: -1, pageShift: [0, 0] }
  /** Cached projection data, kept for inactive (unreferenced) maps too. */
  projectionData: PagedShadowProjectionDataValues = pagedShadowDefaultProjectionData()
  clipmap: PagedShadowLevelCache = {
    levelPageOrigin: [0, 0],
    depthCentre: 0,
    depthRadius: 0,
    wpoThreshold: 0,
  }
  /** The view the occlusion pyramid last held the map by, and the one before
   *  (`occlusion/occlusionView.ts`). */
  occlusionView = { current: occlusionViewOf(), prev: occlusionViewOf() }

  /** Updates a clipmap level's cache state (centimetres) to what `ask` names: its pages are kept unless the light has not been drawn, the
   *  depth range changed or left its margin, or — `wpoInvalidates` — the level's world-position-offset threshold `wpoThreshold` is not
   *  the one its pages were drawn with. Handed one record, its depths read here: a double handed to a call the optimiser leaves in place
   *  is boxed, and the levels are asked at each frame. */
  updateLevel(perLight: PagedShadowLightCache, ask: PagedShadowLevelAsk) {
    const levelPageOrigin = ask.pageOrigin
    const levelRadius = ask.radius
    const depthCentre = ask.depthCentre
    const depthRadius = ask.depthRadius
    const wpoThreshold = ask.wpoThreshold
    const wpoInvalidates = ask.wpoInvalidates
    moveOcclusionView(this.occlusionView)
    const c = this.clipmap
    let cacheValid = perLight.renderedFrame >= 0
    cacheValid = cacheValid && depthRadius === c.depthRadius
    if (cacheValid) {
      const deltaZ = Math.abs(depthCentre - c.depthCentre)
      if (deltaZ + levelRadius > PAGED_SHADOW_SUN_DEPTH_KEEP * c.depthRadius) cacheValid = false
    }
    if (cacheValid && wpoInvalidates && wpoThreshold !== c.wpoThreshold) cacheValid = false
    if (cacheValid) {
      // Leave the view centre and radius where they were for the cached pages.
      this.nextMaps.flags = PAGED_SHADOW_NEXT_KEEPS_PAGES
      this.nextMaps.pageShift[0] = levelPageOrigin[0] - c.levelPageOrigin[0]
      this.nextMaps.pageShift[1] = levelPageOrigin[1] - c.levelPageOrigin[1]
    } else {
      this.nextMaps.flags = 0
      this.nextMaps.pageShift[0] = this.nextMaps.pageShift[1] = 0
      c.depthCentre = depthCentre
      c.depthRadius = depthRadius
      c.wpoThreshold = wpoThreshold
    }
    c.levelPageOrigin[0] = levelPageOrigin[0]
    c.levelPageOrigin[1] = levelPageOrigin[1]
  }

  /** The level's pages are not carried to the next frame: it is drawn anew (a classic cascade whose cache is drawn again). */
  dropPages() {
    this.nextMaps.flags = 0
    this.nextMaps.pageShift[0] = this.nextMaps.pageShift[1] = 0
  }

  /** Update for local lights and inactive lights. */
  update(perLight: PagedShadowLightCache) {
    moveOcclusionView(this.occlusionView)
    if (perLight.renderedFrame >= 0) {
      this.nextMaps.flags = PAGED_SHADOW_NEXT_KEEPS_PAGES
      this.nextMaps.pageShift[0] = this.nextMaps.pageShift[1] = 0
    } else {
      this.nextMaps.flags = 0
    }
  }
}

/** A clipmap's cache key: a change invalidates. `shadow` is the light's own shadow settings, the
 *  record resolved once a light (`shadowOfLight`, the defaults for a light that names none), its
 *  fields (the distance, the cascades, the distance-field cascade's) compared as numbers: a sun
 *  re-created by another of them has no cached page of the old one, whatever the edge, the view's
 *  scale or its switches make of it each frame. */
interface PagedShadowSunCacheKey {
  lightDirection: [number, number, number]
  firstLevel: number
  shadow: LightShadow
}

/** The key an entry holds: the shadow settings' numbers, in the order of `LIGHT_SHADOW_FIELDS`, and
 *  the record they were last read from. */
interface PagedShadowHeldSunKey {
  lightDirection: [number, number, number]
  firstLevel: number
  shadow: number[]
  shadowFrom: LightShadow | undefined
}

/** Whether the shadow settings `shadow` ask other numbers than the key `held` holds, which takes
 *  them. A record is never written once resolved: read field by field only when another than the
 *  last is handed — a read of a field by its name boxes its number, and the suns are keyed at each
 *  frame. */
function takeShadowKey(held: PagedShadowHeldSunKey, shadow: LightShadow) {
  if (shadow === held.shadowFrom) return false
  held.shadowFrom = shadow
  let changed = false
  for (let f = 0; f < LIGHT_SHADOW_FIELDS.length; f++) {
    const value = Number(shadow[LIGHT_SHADOW_FIELDS[f]!])
    changed ||= value !== held.shadow[f]
    held.shadow[f] = value
  }
  return changed
}

/** What recreating a local light's proxy, hence its cache entry, keys by (`PagedShadowLocalShape`): the word
 *  each is at — the light type (0 point, 1 spot), the range, the outer cone angle, the inner cone
 *  angle, the source radius, the soft source radius and the source length. */
export const LOCAL_SHAPE_AT = {
  type: 0,
  range: 1,
  outerCone: 2,
  innerCone: 3,
  sourceRadius: 4,
  softSourceRadius: 5,
  sourceLength: 6,
} as const
export type PagedShadowLocalShape = Float64Array
/** The words of a local light's shape. */
export const LOCAL_SHAPE_WORDS = Object.keys(LOCAL_SHAPE_AT).length

/** The kind of shadow an entry holds: 0 the regular one, 1 a sun's first-person clipmap. */
export type PagedShadowMapType = 0 | 1

/** Names up to this long, together, make a key cheaper by its short form than as JSON, measured; a
 *  longer one is a rope the map's first read flattens, which costs more than the JSON's flat string
 *  (a 64-character id, 165 to 249 ns). `world-light-999` fits. */
const SHORT_KEY_NAMES = 15

/** The key of an entry: the light's id, the view's (none: shared by every view) and the shadow
 *  type, so that no id or view name can read as another's key. As one JSON array, or, short, the
 *  shadow type's one digit, the length of the view's name where it has one, then its name and the
 *  id: a digit first, never the array's bracket. */
export function pagedShadowCacheKey(
  lightId: string,
  view?: string,
  typeTag: PagedShadowMapType = 0,
) {
  const named = view ?? null
  if (lightId.length + (named === null ? 0 : named.length) > SHORT_KEY_NAMES)
    return JSON.stringify([lightId, named, typeTag])
  return named === null ? `${typeTag}|${lightId}` : `${typeTag}${named.length}|${named}${lightId}`
}

/** One light's cache entry. */
export class PagedShadowLightCache {
  renderedFrame = -1
  prevMapId = -1
  mapId = -1
  isUncached = false
  /** Whether its maps keep no page from one frame to the next, as its last setup asked: drawn whole,
   *  uncached, on every frame for the image that shows them — the cache off, a sun's first-person
   *  clipmap, `shadowPrefilteredDistant`, the forced invalidations. Their draw is no cause of the
   *  maps' settle (`markPagedShadowMapsRendered`). A classic sun's cascades keep theirs on a frame
   *  nothing they show moved (`classicSunMoved`): drawn uncached on the frame that moved them, a
   *  cause. */
  keepsNothing = false
  useCover = false
  seenThisFrame = false
  lastSeenFrame = 0
  /** Whether no light referenced it in the last frame planned: its pages kept, none asked. */
  unreferenced = false
  readonly mapCaches: PagedShadowMapCache[]
  /** Whether the light was distant when it was last set up, none before: the part of a local light's
   *  key that is its entry's alone (its pose is the light's, `pagedShadowLightPose`). */
  private wasDistant: boolean | undefined
  /** A sun's clipmap key of the last frame, rewritten in place when it changes. */
  private clipmapCacheKey: PagedShadowHeldSunKey = {
    ...{ lightDirection: [NaN, NaN, NaN], firstLevel: 0, shadow: [], shadowFrom: undefined },
  }
  /** A sun's clipmap (`buildPagedShadowClipmap`), a local light's setup (`addPagedShadowLocalLightShadow`): kept
   *  with the entry, rewritten in place every frame, made anew with a new entry. */
  clipmap?: PagedShadowClipmap
  localSetup?: PagedShadowLocalLightSetup
  /** The scene frame a plan last gave it a turn in (`giveDistantTurns`); -1 never. */
  scheduledFrame = -1

  readonly lightId: string
  /** The view it is drawn for: a sun's clipmap's (`''` the main view's); none for a local light's
   *  maps, which every view shares. */
  readonly view: string | undefined
  /** The kind of shadow it holds: 0 the regular one, 1 a sun's first-person clipmap. */
  readonly typeTag: PagedShadowMapType
  /** Its key in the cache's entries (`pagedShadowCacheKey`). */
  readonly key: string

  constructor(lightId: string, mapCount: number, view?: string, typeTag: PagedShadowMapType = 0) {
    this.lightId = lightId
    this.view = view
    this.typeTag = typeTag
    this.key = pagedShadowCacheKey(lightId, view, typeTag)
    this.mapCaches = Array.from({ length: mapCount }, () => new PagedShadowMapCache())
  }

  /** Whether every map of the light, at the id it now has, goes on with the pages it had last frame. */
  keepsPages() {
    if (this.prevMapId < 0) return false
    for (let i = 0; i < this.mapCaches.length; i++)
      if ((this.mapCaches[i].nextMaps.flags & PAGED_SHADOW_NEXT_KEEPS_PAGES) === 0) return false
    return true
  }

  markRendered(frameIndex: number) {
    this.renderedFrame = frameIndex
  }
  invalidate() {
    this.renderedFrame = -1
  }
  isInvalidated() {
    return this.renderedFrame < 0
  }
  /** Whether the light is distant (`pagedShadowDistantOf`), as its key last said. */
  get distant() {
    return this.wasDistant === true
  }
  /** A distant light that was drawn: all its pages are mapped and drawn, and nothing but a turn
   *  (`giveDistantTurns`) or a change of its key draws them again. */
  isFullyCached() {
    return this.distant && this.renderedFrame >= 0
  }
  markScheduled(frame: number) {
    this.scheduledFrame = frame
  }
  /** The plan stamp its record last changed at (`noteRecord`), and the record as then. */
  private recordChangedAt = 0
  private recordBias = Number.NaN
  private recordFlags = -1
  /** The plan of stamp `frameStamp` writes its maps' records with the resolution bias
   *  `record.levelBias` (a moving light's falls frame after frame) and the flags `record.flags`:
   *  where either differs from the last plan's, the record changed then. Handed the record, the bias
   *  read here: a double handed to a call the optimiser leaves in place is boxed. */
  noteRecord(record: { readonly levelBias: number; readonly flags: number }, frameStamp: number) {
    if (record.levelBias === this.recordBias && record.flags === this.recordFlags) return
    this.recordBias = record.levelBias
    this.recordFlags = record.flags
    this.recordChangedAt = frameStamp
  }
  /** Whether it was drawn since the world last changed, at the plan stamp `worldChangedAt`
   *  (`PagedShadowWorldWatch.changedAt`), and since its own record did: drawn again, it would draw the same
   *  pages. */
  drawnSince(worldChangedAt: number) {
    return this.renderedFrame >= Math.max(worldChangedAt, this.recordChangedAt)
  }
  /** Whether it is owed its turn: a distant light kept, its pages drawn before the world last
   *  changed at `worldChangedAt` or before its record did — what its map shows is stale until its
   *  turn draws it again (`giveDistantTurns`, which gives turns to these alone). One that this frame
   *  draws is owed nothing. */
  owesTurn(worldChangedAt: number) {
    return this.isFullyCached() && !this.drawnSince(worldChangedAt)
  }
  /** The collector's filter: an entry that may hold cached pages to invalidate — neither fully
   *  cached, uncached nor invalidated, and given an id. */
  mayHoldCachedPages() {
    return !(this.isFullyCached() || this.isUncached || this.isInvalidated()) && this.mapId >= 0
  }
  moveToMapId(next: number) {
    this.prevMapId = this.mapId
    this.mapId = next
  }

  /** Invalidates the entry for a changed key, every frame of a setup whose maps keep nothing
   *  (`keepsNothing`, drawn uncached) or a cover turned on or off; a cached <-> uncached transition
   *  invalidates too. */
  private updateCommon(keyChanged: boolean, keepsNothing: boolean, useCover: boolean) {
    if (keepsNothing || keyChanged || useCover !== this.useCover) this.renderedFrame = -1
    this.keepsNothing = keepsNothing
    this.useCover = useCover
    // An invalidated light renders the next frame uncached; uncached <-> cached transitions invalidate.
    const newIsUncached = this.renderedFrame < 0
    if (newIsUncached !== this.isUncached) {
      this.renderedFrame = -1
      this.isUncached = newIsUncached
    }
  }

  /** Updates a clipmap's cache entry: a changed key invalidates it, as a frame that `moved` what its
   *  kept maps show does; `keepsNothing` whether its setup draws it uncached on every frame. */
  updateClipmap(
    key: PagedShadowSunCacheKey,
    moved: boolean,
    keepsNothing: boolean,
    useCover: boolean,
  ) {
    const k = this.clipmapCacheKey
    // The settings first: their numbers are taken whether or not the rest of the key moved.
    const changed =
      takeShadowKey(k, key.shadow) ||
      !sameValues(key.lightDirection, k.lightDirection) ||
      key.firstLevel !== k.firstLevel
    this.updateCommon(changed || moved, keepsNothing, useCover)
    if (changed) {
      copyInto(k.lightDirection, key.lightDirection)
      k.firstLevel = key.firstLevel
    }
  }

  /** Updates a local light's cache entry, as a clipmap's: a moved light (`poseChanged`: its pose or its
   *  shape differs from the one it was last asked at, `pagedShadowLightPose`) or a changed `distant` (whether
   *  the light is, `pagedShadowDistantOf`) invalidates it. */
  updateLocal(poseChanged: boolean, distant: boolean, forceInvalidate: boolean, useCover: boolean) {
    const keyChanged = poseChanged || distant !== this.wasDistant
    this.updateCommon(keyChanged, forceInvalidate, useCover)
    this.wasDistant = distant
  }
}
