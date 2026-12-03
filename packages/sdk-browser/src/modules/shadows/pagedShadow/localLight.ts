import { LIGHT_KIND } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import {
  PAGED_SHADOW_MIPS,
  PAGED_SHADOW_MAP_COARSE,
  PAGED_SHADOW_MAP_COARSE_KEEPS_DYNAMIC,
  PAGED_SHADOW_MAP_DISTANT,
  PAGED_SHADOW_MAP_UNCACHED,
  PAGED_SHADOW_MAP_COVERAGE,
  PAGED_SHADOW_LEVEL0_TEXELS,
  pagedShadowLocalMipLevel,
} from '../../../lighting/shadows/pagedShadow/constants.ts'
import { pagedShadowMapMatrices } from '../../../lighting/shadows/pagedShadow/projection/projectionData.ts'
import {
  PAGED_SHADOW_DEFAULT_MAPS,
  pagedShadowLightPose,
  writeLocalBias,
  writeMobility,
  type PagedShadowBiasTerms,
  type PagedShadowMapSettings,
} from '../../../lighting/shadows/pagedShadow/mapSettings.ts'
import { pagedShadowMapsOf } from '../../../lighting/shadows/pagedShadow/mapViews.ts'
import {
  cubeFaceProjection,
  localWorldToLight,
  POINT_FACE_VIEWS,
  spotMapProjection,
} from './localFaces.ts'
import { pagedShadowDistantOf } from './distantLights.ts'
import type { PagedShadowCacheManager } from './cacheManager.ts'
import {
  LOCAL_SHAPE_AT,
  LOCAL_SHAPE_WORDS,
  type PagedShadowLightCache,
  type PagedShadowLocalShape,
} from './lightCache.ts'
import {
  PAGED_SHADOW_LIGHT_SHADOW,
  type PagedShadowCameraInput,
  type PagedShadowViewport,
} from './clipmap.ts'
import { transformPointRow } from '../../../../../math/src/vector/vector.ts'

/** What every local light's setup reads (metres, world). */
interface PagedShadowLocalLightCommon {
  /** Scene light id (of the cache key). */
  id: string
  /** World position, double. */
  position: ArrayLike<number>
  /** Attenuation radius. */
  range: number
  /** The radius, metres, of a point or spot's source (`emitterRadius`); default 0, a rectangle's too. */
  sourceRadius?: number
  /** The soft radius and the length of the source (`emitterSoftRadius`, `emitterLength`): default 0.
   *  The maps are cut by neither, and a change of either remakes the light's entry all the same. */
  softSourceRadius?: number
  sourceLength?: number
  /** Whether the light is `movable`: only a movable light takes the moving bias (`writeMobility`);
   *  a static or stationary light never moves, so its maps rest at the still bias from its first frame. */
  movable?: boolean
}

/** A point light, a spot or a rectangle as the setup reads it: each kind holds what its maps are
 *  cut by — a spot its axis and the outer cone its map is as wide as (`spotConesOf`, the one it is
 *  lit by), a rectangle its face normal and its unit width axis perpendicular to it. */
export type PagedShadowLocalLightInput =
  | (PagedShadowLocalLightCommon & { kind: 'point' })
  | (PagedShadowLocalLightCommon & {
      kind: 'spot'
      /** The spot's axis. */
      direction: ArrayLike<number>
      /** The outer cone half-angle, radians. */
      outerCone: number
      /** The inner cone half-angle, radians, as declared; default 0. The map is not cut by it. */
      innerCone?: number
    })
  | (PagedShadowLocalLightCommon & {
      kind: 'rect'
      direction: ArrayLike<number>
      right: ArrayLike<number>
    })

/** The data of one map view. */
interface PagedShadowLocalViewData {
  /** World → view, column-major, looking down −Z. */
  view: ArrayLike<number>
  clipToSizeScale: number
  clipToSizeBias: number
}

/** The per-view footprint factors, from our projection (w = −p[11]·depth + p[15]). */
export function pagedShadowLocalViewData(
  camera: PagedShadowCameraInput,
  viewport: PagedShadowViewport,
  into: PagedShadowLocalViewData = { view: camera.view, clipToSizeScale: 0, clipToSizeBias: 0 },
): PagedShadowLocalViewData {
  const p = camera.projection
  const radiusX = Math.fround(Math.fround(2 / viewport.width) / Math.fround(p[0])),
    radiusY = Math.fround(Math.fround(2 / viewport.height) / Math.fround(p[5]))
  const minRadiusClip = Math.min(radiusX, radiusY)
  into.view = camera.view
  into.clipToSizeScale = Math.fround(-p[11] * minRadiusClip)
  into.clipToSizeBias = Math.fround(p[15] * minRadiusClip)
  return into
}

/** What a local light's frame set up: kept by its cache entry, rewritten each frame. */
export interface PagedShadowLocalLightSetup {
  cacheEntry: PagedShadowLightCache
  finestMip: number
}

/** The conservative mip level of a local light. */
function coarsestMipNeeded(
  view: PagedShadowLocalViewData,
  lightOrigin: ArrayLike<number>,
  lightRange: number,
  footprintPerDistance: number,
  levelBias: number,
  pressureBias: number,
  mipMode: number,
) {
  const v = view.view
  // The light's depth is along +Z of its view; the engine's camera looks down −Z.
  const depth = -transformPointRow(v, 2, lightOrigin[0], lightOrigin[1], lightOrigin[2])
  const worldRadius = Math.fround(
    Math.fround(Math.max(0, Math.fround(depth) - lightRange)) * view.clipToSizeScale +
      view.clipToSizeBias,
  )
  const shadowFootprint = Math.fround((worldRadius * footprintPerDistance) / lightRange)
  return pagedShadowLocalMipLevel(shadowFootprint, levelBias, pressureBias, 0, mipMode)
}

/** The finest mip level any of `views` needs of the light being set up, conservatively: its range
 *  the one its shape words hold (`writeLocalShape`), its projection's scale the scratch's, its bias
 *  its maps' (`mapFields`) — no double handed in, as a call the optimiser leaves in place boxes it. */
function finestMipNeeded(
  views: readonly PagedShadowLocalViewData[],
  origin: ArrayLike<number>,
  cache: PagedShadowCacheManager,
  mipMode: number,
) {
  const radius = shape[LOCAL_SHAPE_AT.range],
    levelBias = mapFields.levelBias
  const footprintPerDistance = Math.fround(Math.fround(viewToClip[0]) * PAGED_SHADOW_LEVEL0_TEXELS)
  let finestMip = PAGED_SHADOW_MIPS
  for (let k = 0; k < views.length; k++) {
    const needed = coarsestMipNeeded(
      views[k],
      origin,
      radius,
      footprintPerDistance,
      levelBias,
      cache.pressureBias,
      mipMode,
    )
    finestMip = Math.min(finestMip, needed)
  }
  return finestMip
}

// The frame's scratch: what a light computes before its cache entry is known (the light's record
// copies its pose when it changes), and its maps' rendering matrices, copied into each map's own record.
const direction: [number, number, number] = [0, 0, 0],
  spotView = new Float64Array(16),
  viewToClip = new Float64Array(16)

/** The pose a light's record compares (`pagedShadowLightPose`): the rotation, the position and the shape, one
 *  array the scratch below are slices of. */
const pose = new Float64Array(16 + 3 + LOCAL_SHAPE_WORDS)
const worldToLight = pose.subarray(0, 16),
  preShadow = pose.subarray(16, 19),
  shape: PagedShadowLocalShape = pose.subarray(19)

/** The light's rotation and its maps' projection into the scratch: a spot's one map as wide as its
 *  outer cone, the cube of a point light or a rectangle. */
function localProjection(light: PagedShadowLocalLightInput) {
  localWorldToLight(worldToLight, direction, light)
  if (light.kind !== 'spot') cubeFaceProjection(viewToClip, light)
  else spotMapProjection(spotView, viewToClip, worldToLight, direction, light)
}

/** The flags of a local light's maps: uncached, covered, its last mip's page marked unless the view
 *  turns local coarse pages off (mode 0) — a distant light's always — and, in mode 2, kept with its
 *  dynamic layer cached. */
function localFlags(entry: PagedShadowLightCache, marks: number, distant: boolean) {
  let flags = entry.isUncached ? PAGED_SHADOW_MAP_UNCACHED : 0
  flags |= entry.useCover ? PAGED_SHADOW_MAP_COVERAGE : 0
  flags |= marks === 0 && !distant ? 0 : PAGED_SHADOW_MAP_COARSE
  flags |= distant ? PAGED_SHADOW_MAP_DISTANT : 0
  return flags | (marks === 2 ? PAGED_SHADOW_MAP_COARSE_KEEPS_DYNAMIC : 0)
}

/** What a light writes into each of its maps' records, beside the matrices. */
interface MapFields {
  radius: number
  levelBias: number
  flags: number
  finestMip: number
}

/** The fields of the light being set up, rewritten by each, and its bias's terms. */
const mapFields: MapFields = { radius: 0, levelBias: 0, flags: 0, finestMip: 0 },
  localBias: PagedShadowBiasTerms = { mobility: 0, screen: 0, bias: 0 }

/** Each map's record of a light: its projection matrices, rewritten only when something
 *  invalidated the light, then the fields of the light, its source's size the one its shape words
 *  hold (`writeLocalShape`): read off the light once, not once a map. */
function writeMapRecords(
  entry: PagedShadowLightCache,
  light: PagedShadowLocalLightInput,
  fields: MapFields,
) {
  const updateMatrices = entry.isInvalidated()
  for (let index = 0; index < entry.mapCaches.length; index++) {
    const map = entry.mapCaches[index]
    map.update(entry)
    const data = map.projectionData
    if (updateMatrices) {
      // The local light's projection matrices.
      const shiftedToView = light.kind === 'spot' ? spotView : POINT_FACE_VIEWS[index]
      data.lightViewToClip.set(viewToClip)
      pagedShadowMapMatrices(data, shiftedToView, viewToClip)
      for (let k = 0; k < 3; k++) {
        data.originShift[k] = preShadow[k]
        data.lightDirection[k] = 0
      }
      data.mapLevel = 0
      data.levelsLeft = -1
    }
    data.lightKind = LIGHT_KIND[light.kind]
    data.emitterSize = shape[LOCAL_SHAPE_AT.sourceRadius]
    data.lightRange = fields.radius
    data.ditherTexels = PAGED_SHADOW_LIGHT_SHADOW.ditherTexels
    data.levelBias = fields.levelBias
    data.flags = fields.flags
    data.finestMip = fields.finestMip
  }
}

/** The light's shape words: its kind, range, cones (none but a spot's) and source, read off the
 *  light here — a double a call the optimiser leaves in place is handed is boxed. */
function writeLocalShape(light: PagedShadowLocalLightInput) {
  shape[LOCAL_SHAPE_AT.type] = light.kind === 'spot' ? 1 : 0
  shape[LOCAL_SHAPE_AT.range] = light.range
  shape[LOCAL_SHAPE_AT.outerCone] = light.kind === 'spot' ? light.outerCone : 0
  shape[LOCAL_SHAPE_AT.innerCone] = light.kind === 'spot' ? (light.innerCone ?? 0) : 0
  shape[LOCAL_SHAPE_AT.sourceRadius] = light.sourceRadius ?? 0
  shape[LOCAL_SHAPE_AT.softSourceRadius] = light.softSourceRadius ?? 0
  shape[LOCAL_SHAPE_AT.sourceLength] = light.sourceLength ?? 0
}

/**
 * Sets up a local light's shadow: finds/updates the light's cache entry, computes the finest mip level, and
 * refreshes the cached projection data of each of its maps. The setup returned is the one the
 * entry keeps (`PagedShadowLightCache.localSetup`): the next frame of the same light rewrites it. Its
 * resolution bias and its coarse pages are the settings' (`maps`), its record noted
 * (`PagedShadowLightCache.noteRecord`); a distant light (`pagedShadowDistantOf`) takes the last mip alone, and is
 * drawn again only where its key changed or on a turn the plan gives it once every light is set up
 * (`giveDistantTurns`), where what it would draw changed since it was drawn.
 */
export function addPagedShadowLocalLightShadow(
  cache: PagedShadowCacheManager,
  light: PagedShadowLocalLightInput,
  views: readonly PagedShadowLocalViewData[],
  maps: PagedShadowMapSettings = PAGED_SHADOW_DEFAULT_MAPS,
): PagedShadowLocalLightSetup {
  const origin = light.position
  for (let k = 0; k < 3; k++) preShadow[k] = -origin[k]
  localProjection(light)
  const numMaps = pagedShadowMapsOf(light.kind)
  const cacheEntry = cache.lightEntryFor(light.id, numMaps)

  writeLocalShape(light)
  // The light's bias: the view's, coarser while the light moves (`writeMobility`), its own added.
  const { shadows } = maps
  const frame = maps.frame
  // Moving: the light's pose or shape changed since it was last asked, as an updated light is
  // marked moving, whether or not its cache entry stood in between. The same ask says whether the
  // entry's pages are stale.
  const move = pagedShadowLightPose(cache.lightMoves, light.id, pose, frame)
  if (light.movable) writeMobility(localBias, move, frame, shadows.shadowLightActiveFrameCount)
  else localBias.mobility = 0
  writeLocalBias(localBias, shadows, PAGED_SHADOW_LIGHT_SHADOW.levelBias)
  mapFields.levelBias = localBias.bias
  const needed = finestMipNeeded(views, origin, cache, shadows.shadowMarkPixelPagesMipModeLocal)
  const distant = pagedShadowDistantOf(shadows.shadowDistantLightMode, needed)
  const finestMip = distant ? PAGED_SHADOW_MIPS - 1 : needed
  // Drawn uncached each frame: with the cache off, or as `shadowForceInvalidateLocal` names the light
  // (1 the lights that are not distant, 2 all of them).
  const forced = shadows.shadowForceInvalidateLocal
  const uncached = !cache.cacheEnabled || forced === 2 || (forced === 1 && !distant)
  cacheEntry.updateLocal(
    move.movedAt === frame,
    distant,
    uncached,
    shadows.shadowUseReceiverMaskLocal,
  )
  mapFields.flags = localFlags(cacheEntry, shadows.shadowMarkCoarsePagesLocal, distant)
  cacheEntry.noteRecord(mapFields, cache.frameStamp)
  mapFields.radius = light.range
  mapFields.finestMip = finestMip
  writeMapRecords(cacheEntry, light, mapFields)

  const setup = (cacheEntry.localSetup ??= { cacheEntry, finestMip })
  setup.finestMip = finestMip
  return setup
}
