/**
 * Directional light clipmap, with its cache rule.
 *
 * UNITS. The level arithmetic is in centimetres: a level's radius is 2^(level+1) cm, centres snap
 * on integer centimetres, and the depth range scale is a ratio of that radius. The module
 * computes in centimetres — the camera origin is converted on entry (×100) — and converts only
 * what leaves it: level centres and translations in metres, and the view-to-clip matrices rescaled
 * so they map the metre view space to the clip values the centimetre computation gives. Integer
 * outputs (corner offsets, page offsets) are unitless.
 *
 * MATRICES. The matrices are the engine's: column-major, column-vector (`m[column·4 + row]`).
 * `multiplyMatrix4(out, A, B)` is A·B, B applied first; `transformAffinePoint` applies one to a point.
 */
import { LIGHT_KIND } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import {
  resolveLightShadow,
  type LightShadow,
} from '../../../../../sdk-core/src/contracts/lightShadowOptions.ts'
import type { SunCascades } from '../../../../../sdk-core/src/contracts/sunCascades.ts'
import { FLOAT32_MAX } from '../../../../../math/src/constants.ts'
import { multiplyMatrix4, transposeMatrix4 } from '../../../../../math/src/matrix/matrix4.ts'
import {
  ForwardOrthographicTerms,
  forwardOrthographicProjection,
} from '../../../../../math/src/projection/forwardZ.ts'
import {
  length2,
  normalizeVector3OrZero,
  transformAffinePoint,
} from '../../../../../math/src/vector/vector.ts'
import {
  PAGED_SHADOW_CM_PER_UNIT,
  PAGED_SHADOW_LEVEL0_PAGES,
  PAGED_SHADOW_MAP_COARSE_KEEPS_DYNAMIC,
  PAGED_SHADOW_MAP_FIRST_PERSON,
  PAGED_SHADOW_MAP_COARSE,
  PAGED_SHADOW_MAP_UNCACHED,
  PAGED_SHADOW_MAP_COVERAGE,
  PAGED_SHADOW_UNIT_PER_CM,
  PAGED_SHADOW_LEVEL0_TEXELS,
} from '../../../lighting/shadows/pagedShadow/constants.ts'
import {
  PAGED_SHADOW_DEFAULT_MAPS,
  pagedShadowClipmapConfig,
  pagedShadowFirstPersonClipmapConfig,
  writeLightMobility,
  writeSunBias,
  type PagedShadowBiasTerms,
  type PagedShadowClipmapConfig,
  type PagedShadowMapSettings,
} from '../../../lighting/shadows/pagedShadow/mapSettings.ts'
import {
  copyPagedShadowProjectionGeometry,
  pagedShadowMapMatrices,
  type PagedShadowProjectionDataValues,
} from '../../../lighting/shadows/pagedShadow/projection/projectionData.ts'
import {
  PAGED_SHADOW_MAP_LEVEL_INDEX_SHIFT,
  PAGED_SHADOW_MAP_PREFILTERED_DISTANT,
} from '../../../lighting/shadows/pagedShadow/prefilteredConstants.ts'
import { viewOrigin } from './viewOrigin.ts'
import { classicSunMoved } from '../classic/stillCascades.ts'
import type { PagedShadowCacheManager } from './cacheManager.ts'
import { createLevelAsk, type PagedShadowLightCache } from './lightCache.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'

/** Level radii a level's footprint spans: its corner offset is half of it. */
const LEVEL_SPAN_RADII = 4

// ---- Matrix helpers -------------------------------------------------------------------------------

/** The squared length below which a light direction counts as none: it normalises to zero. */
export const PAGED_SHADOW_MIN_DIRECTION_SQ = 1e-8
/**
 * The world-to-light rotation of the unit direction `d`: the one that takes `d` to +X, without
 * roll. Its rows are the light's axes in the world: `d`; the horizontal axis (−d.y, d.x, 0)/h,
 * h = |(d.x, d.y)|, which keeps the light's Y level; and their cross product (−d.z·d.x/h,
 * −d.z·d.y/h, h), its Z, which leans toward world +Z. A vertical `d` (h = 0) takes world Y as the
 * horizontal axis. Built from the direction's own components, it is exact to the double's rounding
 * (a few units of 2^-52), and the world axes give the identity exactly.
 */
export function pagedShadowWorldToLightRotation(out: Float64Array, d: ArrayLike<number>) {
  const x = d[0],
    y = d[1],
    z = d[2]
  const h = length2(x, y)
  // (cx, cy): the direction's horizontal part made unit, (1, 0) for a vertical `d`.
  let cx = 1,
    cy = 0
  if (h > 0) {
    cx = x / h
    cy = y / h
  }
  out.fill(0)
  // Row 0, the direction; row 1, the horizontal axis; row 2, the third (column-major). Each negated
  // term is `0 −` it: a zero comes out +0, never −0, so the world axes give the identity bit for bit.
  out[0] = x
  out[4] = y
  out[8] = z
  out[1] = 0 - cy
  out[5] = cx
  out[2] = 0 - z * cx
  out[6] = 0 - z * cy
  out[10] = h
  out[15] = 1
  return out
}
/** The face matrix: light +X becomes view +Z. */
export const PAGED_SHADOW_FACE_MATRIX = new Float64Array([
  0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1,
])

// ---- Inputs ------------------------------------------------------------------------------------

/** The main view, in the engine's terms (`EngineCamera`). */
export interface PagedShadowCameraInput {
  /** World → view, column-major, right-handed, looking down −Z (`EngineCamera.view`). */
  view: ArrayLike<number>
  /** Engine projection, column-major (`EngineCamera.projection`): x_clip = p[0]·x_view. */
  projection: ArrayLike<number>
  /** Eye position in world metres, double (`EngineCamera.eye`). */
  eye: ArrayLike<number>
  /** The camera's kind as the engine set it (`EngineCamera.perspective` is exactly 0 or 1). */
  perspective: boolean
  /** The offset from the eye, in metres, the view's clipmaps are centred on (`viewOrigin.ts`): the
   *  point it frames, or what its line of sight meets; zeros or absent for none
   *  (`frame/pagedShadowViewOrigin.ts`, which gates it to an orthographic view). */
  viewTarget?: ArrayLike<number>
  /** The view it draws (`WebgpuView.id`), whose suns' clipmaps are its own; the main one's
   *  (`''`) when none is said. */
  viewId?: string
}

/** The view rect size, in pixels. */
export interface PagedShadowViewport {
  width: number
  height: number
  /**
   * The narrowest width, in pixels, the sun's clipmap sizes its texels for
   * (`shadowClipmapMinCameraViewportWidth`): a frame drawn below it keeps that width's shadow
   * resolution; 0 floors nothing. Local lights read `width` and `height` only.
   */
  minScreenWidth?: number
}

/** What every light's maps add to the resolution bias and scale the texel dither by, whatever the
 *  light: a light carries neither of its own. */
export const PAGED_SHADOW_LIGHT_SHADOW = { levelBias: 0, ditherTexels: 1 } as const

/** A directional light as the clipmap reads it. */
export interface PagedShadowDirectionalLightInput {
  /** Scene light id (of the cache key). */
  id: string
  /** Propagation direction, from the sun toward the ground (the light's direction). */
  direction: ArrayLike<number>
  /** Whether the light is `movable`: only a movable light takes the moving bias (`writeLightMobility`). */
  movable?: boolean
  /** The cascades the frame laid for it (`sunCascades`): no part of the cache key. */
  cascades?: SunCascades
  /** Whether this is the sun's first-person clipmap (`shadowFirstPersonClipmap`): its own levels, no
   *  cache (drawn again each frame), its maps flagged (`PAGED_SHADOW_MAP_FIRST_PERSON`) for the objects that stand
   *  for a first-person one alone. Its `id` names it apart from the sun's own. */
  firstPerson?: boolean
  /** The classic cascades the sun is drawn in (`shadowVirtualEnable` off): its entry holds one map more for each, after its levels' (`pagedShadowClipmapCascadeMap`). */
  cascadeMaps?: number
  /** The light's own shadow settings (`LightShadow`; absent, the defaults): part of the cache key,
   *  as a light that any of them re-creates holds none of its cached pages. */
  shadow?: LightShadow
}

/** A level's data, outputs in metres. */
interface PagedShadowClipmapLevel {
  /** Level's view-to-clip, mapping metre view space (the centimetre matrix rescaled). */
  viewToClip: Float64Array
  /** Snapped level centre, world metres (double); originShift = −worldCentre. */
  worldCentre: [number, number, number]
  cornerFromLast: [number, number]
  /** The level's cell in the pages' grid, the depth its cache entry was last asked at and the depth radius it holds (centimetres): what a classic cascade's own map is asked the same. */
  pageCell: [number, number]
  depthCentre: number
  depthRadius: number
  /** Square of the distance, metres, past which the level draws no object's offset; 0 where the
   *  rule is off (`writeWpoThreshold`). */
  wpoThreshold: number
  /** The clip depth short of which a moving caster is not drawn into the level
   *  (`PagedShadowProjectionDataValues.dynamicDepthCullRange`); 0 for no limit. */
  dynamicCullNear: number
  /** The far end of that range: the greatest float for no limit; with the prefiltered distant shadow
   *  the clip depth of the level's own radius, the range the band the level draws into the filtered
   *  pages. */
  dynamicCullFar: number
}

export interface PagedShadowClipmap {
  light: PagedShadowDirectionalLightInput
  cacheEntry: PagedShadowLightCache
  /** Unit propagation direction (the light's direction). */
  lightDirection: [number, number, number]
  /** Rotation only: world → light view (+Z along the light). */
  lightViewRotation: Float64Array
  /** Clipmap origin (the camera position, moved onto an orthographic view's target), world metres. */
  originWorld: [number, number, number]
  firstLevel: number
  levelBias: number
  levels: PagedShadowClipmapLevel[]
}

/** What a level asks of its cache entry (`PagedShadowMapCache.updateLevel`), written before each ask. */
const levelAsk = frameRecord(createLevelAsk())

/** A level's radius in centimetres (float). */
export function pagedShadowClipmapLevelRadiusCm(absoluteLevel: number) {
  return Math.fround(Math.pow(2, Math.fround(absoluteLevel + 1)))
}

/**
 * The suns' clipmaps the view named `view` last planned in `cache` (its regular ones: no
 * first-person clipmap), written into `out` from its start: how many. Each the one its entry keeps,
 * rewritten in place at the view's next plan — its origin (`originWorld`, an orthographic view's
 * target), its light's way (`lightDirection`) and its resolution bias (`levelBias`) — so a caster
 * that tells the maps its changes before they plan reads the plan before. Allocates nothing.
 */
export function pagedShadowViewSuns(
  cache: { readonly entryList: readonly PagedShadowLightCache[] } | undefined,
  view: string,
  out: PagedShadowClipmap[],
) {
  let n = 0
  if (!cache) return n
  const entries = cache.entryList
  for (let k = 0; k < entries.length; k++) {
    const entry = entries[k]!
    if (entry.view === view && entry.typeTag === 0 && entry.clipmap) out[n++] = entry.clipmap
  }
  return n
}

/** The shadow settings of a light that names none: every default. */
const DEFAULT_LIGHT_SHADOW = /* @__PURE__ */ resolveLightShadow({})
// The frame's scratch: what a clipmap computes before its cache entry is known, or reads once.
const direction: [number, number, number] = [0, 0, 0],
  cacheKey = frameRecord({
    lightDirection: direction,
    firstLevel: 0,
    shadow: DEFAULT_LIGHT_SHADOW,
  }),
  worldToLightRotation = new Float64Array(16),
  worldToLightView = new Float64Array(16),
  viewToWorldRotation = new Float64Array(16),
  lastLevelSnap = new Float64Array(3),
  eyeInLight = new Float64Array(3),
  originScratch = new Float64Array(3),
  swc = new Float64Array(3),
  corner = new Float64Array(2),
  entryCell: [number, number] = [0, 0],
  // Where the level before ends its band toward the light, centimetres: 0 before the first level,
  // each level's projection writing its own end over it (`projectLevel`).
  bandEnd = new Float64Array(1),
  // A level's projection from metres, written at each level (`projectLevel`).
  levelBox = new ForwardOrthographicTerms()

/** The clipmap `cacheEntry` keeps, made with it. */
function heldClipmap(cacheEntry: PagedShadowLightCache) {
  return (cacheEntry.clipmap ??= {
    light: {
      id: '',
      direction: [0, 0, 0],
      movable: false,
      cascades: undefined,
      firstPerson: false,
      cascadeMaps: 0,
      shadow: undefined,
    },
    cacheEntry,
    lightDirection: [0, 0, 0],
    lightViewRotation: new Float64Array(16),
    originWorld: [0, 0, 0],
    firstLevel: 0,
    levelBias: 0,
    levels: [],
  })
}

/** Level `k` of `levels`, made the first time. */
const heldLevel = (levels: PagedShadowClipmapLevel[], k: number) =>
  (levels[k] ??= {
    viewToClip: new Float64Array(16),
    worldCentre: [0, 0, 0],
    cornerFromLast: [0, 0],
    pageCell: [0, 0],
    depthCentre: 0,
    depthRadius: 0,
    wpoThreshold: 0,
    dynamicCullNear: 0,
    dynamicCullFar: FLOAT32_MAX,
  })

/** The projection's X scale in centimetre units: a perspective scale is unitless, an orthographic
 *  one is 1 / half-width, per centimetre here. */
const projectionScaleX = ({ projection, perspective }: PagedShadowCameraInput) =>
  perspective ? projection[0] : projection[0] / PAGED_SHADOW_CM_PER_UNIT

/** What a sun's clipmap works out of its view before its levels, written in place
 *  (`createPagedShadowClipmap`): the view's half width (1 over its projection's X scale) and the light's
 *  bias terms (`PagedShadowBiasTerms`), its screen's written by `clipmapScreenBias`. A double handed to or
 *  returned from a call the optimiser leaves in place is boxed, and every sun is set up each frame. */
const sunView = { halfWidth: 0 },
  sunBias: PagedShadowBiasTerms = { mobility: 0, screen: 0, bias: 0 }

/** The clipmap's resolution bias from the screen, into the sun's bias terms: log2 of the level-0
 *  texels a pixel spans, the setting's width (`PagedShadowViewport.minScreenWidth`) the floor of the drawn
 *  one; an orthographic view takes the wider of its own width, its half width doubled, and the
 *  drawn one. */
function clipmapScreenBias(camera: PagedShadowCameraInput, viewport: PagedShadowViewport) {
  let screenWidthPx = viewport.width
  if (!camera.perspective) screenWidthPx = Math.max(Math.ceil(sunView.halfWidth * 2), screenWidthPx)
  screenWidthPx = Math.max(viewport.minScreenWidth ?? 0, screenWidthPx)
  // An orthographic view has no field of view to scale by: its projection scale is 1.
  const texelsPerPixel = Math.fround(0.5 / (camera.perspective ? camera.projection[0] : 1))
  sunBias.screen = Math.log2(
    Math.fround(texelsPerPixel * Math.fround(PAGED_SHADOW_LEVEL0_TEXELS / screenWidthPx)),
  )
}

/** The first level of a view: the settings', an orthographic view's own width raising it
 *  (`shadowOrthoEstimateClipmapLevels`), then `shadowOrthoClipmapLodBias` levels added, never below 0. */
function firstLevelOf(config: PagedShadowClipmapConfig, isOrthographic: boolean) {
  if (!isOrthographic || !config.orthoEstimateLevels) return config.firstLevel
  const orthoFirstLevel = Math.floor(Math.log2(Math.fround(sunView.halfWidth)))
  return Math.max(Math.max(config.firstLevel, orthoFirstLevel) + config.orthoLodBias, 0)
}

/** The light's cache entry told this frame's key — its first level and its own shadow settings —,
 *  whether the frame `moved` what its kept maps show, whether its setup keeps no page
 *  (`keepsNothing`) and whether it draws for the receivers' cover (`useCover`). */
function updateEntry(
  cacheEntry: PagedShadowLightCache,
  light: PagedShadowDirectionalLightInput,
  firstLevel: number,
  moved: boolean,
  keepsNothing: boolean,
  useCover: boolean,
) {
  cacheKey.firstLevel = firstLevel
  cacheKey.shadow = light.shadow ?? DEFAULT_LIGHT_SHADOW
  cacheEntry.updateClipmap(cacheKey, moved, keepsNothing, useCover)
}

/** The eye's place at the last level's snap, into `lastLevelSnap`: the origin the levels' corners
 *  are counted from, in whole steps of that level. */
function snapLastLevel(ox: number, oy: number, oz: number, lastLevel: number) {
  transformAffinePoint(lastLevelSnap, worldToLightView, ox, oy, oz)
  const lastLevelRadius = Math.trunc(pagedShadowClipmapLevelRadiusCm(lastLevel)) // int
  const ux = Math.floor(lastLevelSnap[0] / lastLevelRadius + 0.5),
    uy = Math.floor(lastLevelSnap[1] / lastLevelRadius + 0.5)
  lastLevelSnap[0] = ux * lastLevelRadius
  lastLevelSnap[1] = uy * lastLevelRadius
}

/** The clip depth of the view-space depth `z` (centimetres) under the level's reversed-Z
 *  orthographic projection of depth scale `zScale`: its depth row, `-zScale · z` and the offset term
 *  `viewToClip[14]`. */
const depthOfViewZ = (viewToClip: ArrayLike<number>, zScale: number, z: number) =>
  z * -zScale + viewToClip[14]

/** The level's view-to-clip from metres, over the depth radius its cache entry holds
 *  (`level.depthRadius`), and the distances its moving casters are drawn between; where the level
 *  ends its band (centimetres) written over the one before's (`bandEnd`). No number handed in or
 *  out: a double a call the optimiser leaves in place takes or returns is boxed, at each level of
 *  each frame. */
function projectLevel(
  clipmap: PagedShadowClipmap,
  level: PagedShadowClipmap['levels'][number],
  levelEntry: PagedShadowClipmap['cacheEntry']['mapCaches'][number],
  absoluteLevel: number,
  config: PagedShadowClipmapConfig,
) {
  const halfWidthCm = 2 * pagedShadowClipmapLevelRadiusCm(absoluteLevel),
    depthRadius = level.depthRadius,
    prevCullDistance = bandEnd[0]
  // The level's view-to-clip from metres; its depth offset 1 − zOffset·zScale is unitless,
  // taken from the centimetre values themselves: the exact value, no unit round trip. The
  // distance its moving casters are drawn to is the level's own radius less the resolution bias.
  const cullingEnd = pagedShadowClipmapLevelRadiusCm(absoluteLevel - clipmap.levelBias)
  let zScale: number, zOffset: number
  level.dynamicCullNear = 0
  if (config.forceInvalidate && config.cullTightly) {
    // Nothing is cached: the far plane is the end of the range the level shows, no eye shift.
    zScale = 1 / (cullingEnd + depthRadius)
    zOffset = depthRadius
  } else {
    zScale = 0.5 / depthRadius
    zOffset = depthRadius + (eyeInLight[2] - levelEntry.clipmap.depthCentre)
    // The moving casters are uncached (the receiver cover): culled past the range the level shows.
    if (config.useCover && config.cullTightly)
      level.dynamicCullNear = 1 - (cullingEnd + zOffset) * zScale
  }
  levelBox.halfWidth = levelBox.halfHeight = halfWidthCm * PAGED_SHADOW_UNIT_PER_CM
  levelBox.depthScale = zScale * PAGED_SHADOW_CM_PER_UNIT
  levelBox.depthOffset = zOffset * PAGED_SHADOW_UNIT_PER_CM
  const viewToClip = forwardOrthographicProjection(level.viewToClip, levelBox)
  viewToClip[14] = 1 - zOffset * zScale

  level.dynamicCullFar = FLOAT32_MAX
  if (config.prefilteredDistant) {
    // The band this level draws into the filtered pages: from where the level before ends its band
    // to the end of this one's, toward the light (the clip depth of a point `distance` along it is
    // that of -distance in the level's view).
    level.dynamicCullNear = depthOfViewZ(viewToClip, zScale, -prevCullDistance)
    level.dynamicCullFar = depthOfViewZ(viewToClip, zScale, -cullingEnd)
  }
  bandEnd[0] = cullingEnd
}

/** The level's corner snapped to whole steps of `snapCm` under the eye, into `corner`, its offset from the last level's written into `level`, and its world centre in `swc`. */
function snapLevel(level: PagedShadowClipmap['levels'][number], snapCm: number) {
  const csx = Math.floor(eyeInLight[0] / snapCm + 0.5),
    csy = Math.floor(eyeInLight[1] / snapCm + 0.5)
  const snappedX = csx * snapCm,
    snappedY = csy * snapCm
  corner[0] = -Math.trunc(csx) + LEVEL_SPAN_RADII / 2
  corner[1] = Math.trunc(csy) + LEVEL_SPAN_RADII / 2
  transformAffinePoint(swc, viewToWorldRotation, snappedX, snappedY, eyeInLight[2])

  // The corner offset relative to the origin snapped at the last level, in whole snap steps.
  const levelX = Math.trunc(-snappedX),
    levelY = Math.trunc(snappedY)
  const lastX = Math.trunc(-lastLevelSnap[0]),
    lastY = Math.trunc(lastLevelSnap[1])
  const bias = (LEVEL_SPAN_RADII / 2) * Math.trunc(snapCm)
  level.cornerFromLast[0] = Math.trunc((levelX - lastX + bias) / snapCm) | 0
  level.cornerFromLast[1] = Math.trunc((levelY - lastY + bias) / snapCm) | 0
}

/** Level `levelIndex` of `clipmap` (its first level `firstLevel`, the depth of its levels
 *  `depthSpanRatio` times their radius): its snapped corner, its offset from the last level's, its
 *  cache entry's depth range and its projection from metres, which ends its band where the level
 *  before ended its own (`bandEnd`). */
function buildLevel(
  clipmap: PagedShadowClipmap,
  levelIndex: number,
  firstLevel: number,
  depthSpanRatio: number,
  config: PagedShadowClipmapConfig,
) {
  const level = heldLevel(clipmap.levels, levelIndex)
  const absoluteLevel = levelIndex + firstLevel
  const levelRadiusCm = pagedShadowClipmapLevelRadiusCm(absoluteLevel)
  const snapCm = levelRadiusCm

  snapLevel(level, snapCm)

  const levelEntry = clipmap.cacheEntry.mapCaches[levelIndex]
  let depthRadius = levelRadiusCm * depthSpanRatio
  entryCell[0] = corner[0] * (PAGED_SHADOW_LEVEL0_PAGES >> 2)
  entryCell[1] = corner[1] * (PAGED_SHADOW_LEVEL0_PAGES >> 2)

  writeWpoThreshold(level, absoluteLevel, config, clipmap)
  levelAsk.pageOrigin = entryCell
  levelAsk.radius = levelRadiusCm
  levelAsk.depthCentre = eyeInLight[2]
  levelAsk.depthRadius = depthRadius
  levelAsk.wpoThreshold = level.wpoThreshold
  levelAsk.wpoInvalidates = config.wpoInvalidatesOnScale
  levelEntry.updateLevel(clipmap.cacheEntry, levelAsk)
  depthRadius = levelEntry.clipmap.depthRadius
  level.pageCell[0] = entryCell[0]
  level.pageCell[1] = entryCell[1]
  level.depthCentre = eyeInLight[2]
  level.depthRadius = depthRadius

  projectLevel(clipmap, level, levelEntry, absoluteLevel, config)
  for (let k = 0; k < 3; k++) level.worldCentre[k] = swc[k] * PAGED_SHADOW_UNIT_PER_CM
}

/** The light's bias, into its clipmap: the view's (`clipmapScreenBias`), coarser while the light
 *  moves (`writeLightMobility`, by its `pose`: its direction). */
function writeLevelBias(
  clipmap: PagedShadowClipmap,
  cache: PagedShadowCacheManager,
  light: PagedShadowDirectionalLightInput,
  maps: PagedShadowMapSettings,
  pose: ArrayLike<number>,
) {
  const { shadows } = maps
  const frame = maps.frame,
    active = shadows.shadowLightActiveFrameCount
  if (light.firstPerson) sunBias.mobility = 1
  else if (light.movable)
    writeLightMobility(sunBias, cache.lightMoves, light.id, pose, frame, active)
  else sunBias.mobility = 0
  writeSunBias(sunBias, shadows, PAGED_SHADOW_LIGHT_SHADOW.levelBias)
  clipmap.levelBias = sunBias.bias
}

/** The light's clipmap held by its cache entry, rewritten for this frame's light, direction, origin and first level. */
function fillClipmap(
  clipmap: PagedShadowClipmap,
  light: PagedShadowDirectionalLightInput,
  lightDirection: ArrayLike<number>,
  origin: ArrayLike<number>,
  firstLevel: number,
) {
  // The light copied into the clipmap's own: the frame's input is rewritten for its next sun.
  const own = clipmap.light
  own.id = light.id
  own.direction = light.direction
  own.movable = light.movable
  own.cascades = light.cascades
  own.firstPerson = light.firstPerson
  own.cascadeMaps = light.cascadeMaps
  own.shadow = light.shadow
  for (let k = 0; k < 3; k++) {
    clipmap.lightDirection[k] = lightDirection[k]
    clipmap.originWorld[k] = origin[k]
  }
  clipmap.lightViewRotation.set(worldToLightView)
  clipmap.firstLevel = firstLevel
}

/** The levels of `clipmap` from `firstLevel` to `lastLevel` about the world origin `origin` (metres), its entry's
 *  `cacheEntry`: the last level snapped and the eye put in the light's view, in centimetres, each level built in turn (the
 *  depth of the levels `depthSpanRatio` times their radius) and its projection data stored in its map of the entry. */
function buildLevels(
  clipmap: PagedShadowClipmap,
  cacheEntry: PagedShadowLightCache,
  origin: ArrayLike<number>,
  firstLevel: number,
  lastLevel: number,
  depthSpanRatio: number,
  config: PagedShadowClipmapConfig,
) {
  const ox = origin[0] * PAGED_SHADOW_CM_PER_UNIT,
    oy = origin[1] * PAGED_SHADOW_CM_PER_UNIT,
    oz = origin[2] * PAGED_SHADOW_CM_PER_UNIT
  snapLastLevel(ox, oy, oz, lastLevel)
  transformAffinePoint(eyeInLight, worldToLightView, ox, oy, oz)
  const levelCount = lastLevel - firstLevel + 1
  clipmap.levels.length = Math.min(clipmap.levels.length, levelCount)
  bandEnd[0] = 0
  for (let levelIndex = 0; levelIndex < levelCount; levelIndex++)
    buildLevel(clipmap, levelIndex, firstLevel, depthSpanRatio, config)
  for (let i = 0; i < levelCount; i++)
    pagedShadowClipmapProjectionData(clipmap, i, cacheEntry.mapCaches[i].projectionData, config)
}

/**
 * Builds a clipmap: finds/updates the light's cache entry, builds
 * every level, runs the per-level cache test and stores each level's projection data in its cache
 * entry (`cacheEntry.mapCaches[i].projectionData`). The clipmap returned is the one the
 * entry keeps (`PagedShadowLightCache.clipmap`): the next frame of the same light rewrites it. Its levels,
 * their depth range, its coarse pages and its resolution bias are the settings' (`maps`).
 */
export function createPagedShadowClipmap(
  cache: PagedShadowCacheManager,
  light: PagedShadowDirectionalLightInput,
  camera: PagedShadowCameraInput,
  viewport: PagedShadowViewport,
  maps: PagedShadowMapSettings = PAGED_SHADOW_DEFAULT_MAPS,
): PagedShadowClipmap {
  const { shadows } = maps,
    config = light.firstPerson
      ? pagedShadowFirstPersonClipmapConfig(shadows)
      : pagedShadowClipmapConfig(shadows)
  const lightDirection = normalizeVector3OrZero(
    direction,
    light.direction,
    PAGED_SHADOW_MIN_DIRECTION_SQ,
  )
  pagedShadowWorldToLightRotation(worldToLightRotation, lightDirection)
  multiplyMatrix4(worldToLightView, PAGED_SHADOW_FACE_MATRIX, worldToLightRotation)
  transposeMatrix4(viewToWorldRotation, worldToLightView)

  // Perspective or not, from the camera's own kind rather than M[3][3] < 1.
  sunView.halfWidth = 1 / projectionScaleX(camera)
  clipmapScreenBias(camera, viewport)

  // World origin in metres: the eye, moved onto an orthographic view's target (`viewOrigin`).
  const origin = viewOrigin(originScratch, camera)

  const firstLevel = firstLevelOf(config, !camera.perspective)
  const lastLevel = Math.max(firstLevel, config.lastLevel)
  const levelCount = lastLevel - firstLevel + 1

  const shadowType = light.firstPerson ? 1 : 0
  const cacheEntry = cache.lightEntryFor(
    light.id,
    levelCount + (light.cascadeMaps ?? 0),
    camera.viewId ?? '',
    shadowType,
  )
  const clipmap = heldClipmap(cacheEntry)
  writeLevelBias(clipmap, cache, light, maps, lightDirection)
  // A clipmap that keeps nothing from one frame to the next is drawn uncached on every frame (the
  // first-person one always, and biased as a moving light); a classic sun's cascades keep theirs,
  // drawn uncached on a frame that moved them alone — a change, a cause of the maps' settle.
  const edge = light.cascades?.edge ?? 0
  const keepsNothing = !cache.cacheEnabled || (config.forceInvalidate && !config.keepsStill)
  const moved =
    config.keepsStill &&
    classicSunMoved(cacheEntry, camera, viewport, edge, clipmap.levelBias, maps)
  updateEntry(cacheEntry, light, firstLevel, moved, keepsNothing, config.useCover)

  fillClipmap(clipmap, light, lightDirection, origin, firstLevel)
  buildLevels(
    clipmap,
    cacheEntry,
    origin,
    firstLevel,
    lastLevel,
    shadows.shadowClipmapZRangeScale,
    config,
  )
  return clipmap
}

/**
 * Makes map `mapIndex` of the clipmap's entry (one past its levels, `PagedShadowDirectionalLightInput.cascadeMaps`) the map of a classic cascade drawn in level `levelIndex`: the level's
 * geometry by reference, its own pages, cache state and draw bias, as each cascade has a shadow map of its own. Two cascades of one level are two maps.
 */
export function pagedShadowClipmapCascadeMap(
  clipmap: PagedShadowClipmap,
  levelIndex: number,
  mapIndex: number,
  wpoInvalidates: boolean,
) {
  const { cacheEntry } = clipmap
  const level = clipmap.levels[levelIndex]
  const map = cacheEntry.mapCaches[mapIndex]
  copyPagedShadowProjectionGeometry(
    map.projectionData,
    cacheEntry.mapCaches[levelIndex].projectionData,
  )
  levelAsk.pageOrigin = level.pageCell
  levelAsk.radius = pagedShadowClipmapLevelRadiusCm(clipmap.firstLevel + levelIndex)
  levelAsk.depthCentre = level.depthCentre
  levelAsk.depthRadius = level.depthRadius
  levelAsk.wpoThreshold = level.wpoThreshold
  levelAsk.wpoInvalidates = wpoInvalidates
  map.updateLevel(cacheEntry, levelAsk)
  return map
}

/**
 * The square of the distance, in metres, past which a clipmap level draws no object's offset,
 * written into `level` (0 where `config` turns the rule off): the
 * level is shown from far enough that the motion of an object whose offset stops nearer than its
 * `config.wpoLodBias` levels past the distance cannot be seen in it. Two to the power of twice the
 * level less that bias and the clipmap's resolution bias (`clipmap.levelBias`, that of its levels'
 * records), rounded up to a whole
 * level — the levels are powers of two, so a change of the view redraws no page for it unless
 * `shadowClipmapWpoDisableDistanceInvalidateOnScaleChange` is on —, the radius' centimetres taken to
 * metres. An object evaluates its offset in the level while this does not pass its own square
 * (`wpoAllowed`, `../../../visibility/shader/wpoGraphWgsl.ts`). Written, not returned: a double a
 * call the optimiser leaves in place returns is boxed.
 */
function writeWpoThreshold(
  level: PagedShadowClipmapLevel,
  absoluteLevel: number,
  config: PagedShadowClipmapConfig,
  clipmap: PagedShadowClipmap,
) {
  if (!config.wpoDisable) {
    level.wpoThreshold = 0
    return
  }
  const shown = Math.ceil(absoluteLevel - config.wpoLodBias - clipmap.levelBias)
  level.wpoThreshold = Math.fround(
    Math.pow(2, 2 * shown) * PAGED_SHADOW_UNIT_PER_CM * PAGED_SHADOW_UNIT_PER_CM,
  )
}

/** The projection shader data, written into the record `out`. */
function pagedShadowClipmapProjectionData(
  clipmap: PagedShadowClipmap,
  levelIndex: number,
  out: PagedShadowProjectionDataValues,
  config: PagedShadowClipmapConfig,
) {
  const level = clipmap.levels[levelIndex]
  const originShift = out.originShift
  for (let k = 0; k < 3; k++) {
    originShift[k] = -level.worldCentre[k]
    out.lightDirection[k] = -clipmap.lightDirection[k]
    // The world origin plus the origin shift, as a 3-vector of floats.
    out.clipmapOrigin[k] = clipmap.originWorld[k] + originShift[k]
  }
  out.lightViewToClip.set(level.viewToClip)
  pagedShadowMapMatrices(out, clipmap.lightViewRotation, level.viewToClip)
  out.cornerSteps[0] = level.cornerFromLast[0]
  out.cornerSteps[1] = level.cornerFromLast[1]
  const mapLevel = clipmap.firstLevel + levelIndex
  const levelsAfterThis = clipmap.levels.length - levelIndex
  let flags = clipmap.cacheEntry.isUncached ? PAGED_SHADOW_MAP_UNCACHED : 0
  if (config.coarseFrom >= 0) {
    if ((mapLevel >= config.coarseFrom && mapLevel <= config.coarseTo) || levelsAfterThis === 1)
      flags |= PAGED_SHADOW_MAP_COARSE
  }
  if (config.useCover) flags |= PAGED_SHADOW_MAP_COVERAGE
  if (clipmap.light.firstPerson) flags |= PAGED_SHADOW_MAP_FIRST_PERSON
  if (config.keepsDynamic) flags |= PAGED_SHADOW_MAP_COARSE_KEEPS_DYNAMIC
  if (config.prefilteredDistant)
    flags |=
      PAGED_SHADOW_MAP_PREFILTERED_DISTANT | (levelIndex << PAGED_SHADOW_MAP_LEVEL_INDEX_SHIFT)
  out.lightKind = LIGHT_KIND.directional
  out.lightRange = 0
  out.levelBias = clipmap.levelBias
  out.emitterSize = 0 // a directional light has no source radius
  out.mapLevel = mapLevel
  out.wpoThreshold = level.wpoThreshold
  out.dynamicDepthCullRange[0] = level.dynamicCullNear
  out.dynamicDepthCullRange[1] = level.dynamicCullFar
  out.levelsLeft = levelsAfterThis
  out.flags = flags
  out.ditherTexels = PAGED_SHADOW_LIGHT_SHADOW.ditherTexels
  out.finestMip = 0
}
