import {
  VSM_UNIT_PER_CM,
  VSM_CM_PER_UNIT,
  VSM_LEVEL0_TEXELS,
  VSM_PAGE_TEXELS,
} from '../vsm/constants.ts'
import {
  DEFAULT_SUN_CASCADES,
  cascadeCount,
  cascadeSphereOf,
  createCascadeRange,
  type SunCascadeSettings,
  type ViewCascadeSettings,
  type Written,
} from './cascadeSplits.ts'
import { localMip, sunLevelIndex } from './denseLevels.ts'
import { localTileSide, tileSide, type AtlasMap, type DrawBias } from './atlas/atlasPlan.ts'
import { DEFAULT_SHADOW_BIAS } from '../../../../../sdk-core/src/scene/light/fields.ts'
import {
  NO_USER_BIAS,
  cascadeDrawBias,
  spotDrawBias,
  type DrawBiasSettings,
  type UserBias,
} from './atlas/drawBias.ts'

/**
 * THE PAGES A CLASSIC SHADOW MAP DRAWS (`shadowVirtualEnable` off), as the entries the dense marking asks for (`vsmMarkDense`, `markingPass.ts`): a map of fixed resolution
 * whose every page is resident, drawn again as what it shows moves (`stillCascades.ts`). A sun's cascade is the clipmap level whose texels are the nearest at or above those the cascade's resolution would
 * give, and the pages of that level its bounding sphere covers; a local light's map is the one mip of its map whose texels are the nearest at or under its resolution, every page.
 * The texels land on the pages' grid, so a cascade has between half and all of the resolution asked: the pool's pages are what the dense maps cost, and a level of the clipmap is the only map a sun's cascade can draw in.
 */

/** The entries one frame holds: more are left out. */
export const DENSE_MAX_ENTRIES = 256
/** The words of an entry: the sphere's centre (three floats) and radius, the map, the mip, the kind (`VSM_DENSE_KIND`) and a spare. */
export const DENSE_ENTRY_WORDS = 8
const KIND_SPHERE = 0
const KIND_WHOLE = 1

/** A sun whose clipmap's maps are `levelCount` from the id `firstId`, the first of them the absolute level `firstLevel`; the map of its cascade `k` is the id `levelCount + k` past `firstId`. */
export interface DenseSun {
  readonly firstId: number
  readonly firstLevel: number
  readonly levelCount: number
  readonly settings?: SunCascadeSettings
  /** The light's own bias factors. */
  readonly user?: UserBias
}

/** A local light's `mapCount` maps from the id `firstId`, drawn at `resolution` texels a side (held to its mip of last frame past the cache updates' limit, `capResolutionChanges`). */
export interface DenseLocal {
  /** The light's identity, stable from frame to frame (its map ids are not). */
  readonly key: string | number
  readonly spot: boolean
  readonly firstId: number
  readonly mapCount: number
  resolution: number
  /** Its maps leave the movable casters out (`shadowCachedCastFromMovable` off). */
  readonly noDynamic?: boolean
  /** The light's own bias factors. */
  readonly user?: UserBias
}

/** The view's axes, in the world's units: where it looks, the tangents of its half fields, its near plane (centimetres). */
export interface DenseCamera {
  readonly perspective: boolean
  readonly forward: ArrayLike<number>
  readonly tanX: number
  readonly tanY: number
}

/** The tiles a frame's maps ask of the atlas (`atlas/atlasPlan.ts`): the first `count` of `maps`, each record, and the bias it carries (`biases`, of the same rank), held from
 *  frame to frame and written again in place. */
export interface DenseTiles {
  readonly maps: Written<AtlasMap>[]
  readonly biases: Written<DrawBias>[]
  count: number
}

/** Tiles to write a frame's into (`writeDenseEntries`). */
export const createDenseTiles = (): DenseTiles => ({ maps: [], biases: [], count: 0 })

/** Takes the next tile of `tiles` for the map `mapId`, at `mip`, `side` texels a side, with no bias yet, and returns its rank. */
function takeTile(
  tiles: DenseTiles,
  mapId: number,
  mip: number,
  side: number,
  noDynamic: boolean | undefined,
) {
  const at = tiles.count++
  const tile = (tiles.maps[at] ??= {
    mapId: 0,
    mip: 0,
    side: 0,
    noDynamic: undefined,
    bias: undefined,
  })
  tile.mapId = mapId
  tile.mip = mip
  tile.side = side
  tile.noDynamic = noDynamic
  tile.bias = undefined
  return at
}

/** The bias record of the tile of rank `at` (`takeTile`). */
const tileBias = (tiles: DenseTiles, at: number) =>
  (tiles.biases[at] ??= { constant: 0, slope: 0, maxSlope: 0 })

/** The words of the entry of rank `count` of `words`, of `kind`, in map `mapId` at `mip`, and its first word; -1 past `DENSE_MAX_ENTRIES`, where none is written. Its
 *  sphere's floats are written by the caller where they are worked out: a double handed to a call the optimiser leaves in place is boxed. */
function entryWords(words: Uint32Array, count: number, kind: number, mapId: number, mip: number) {
  if (count >= DENSE_MAX_ENTRIES) return -1
  const at = count * DENSE_ENTRY_WORDS
  words[at + 4] = mapId
  words[at + 5] = mip
  words[at + 6] = kind
  words[at + 7] = 0
  return at
}

/** The sphere, the range and the bias a cascade is worked out with (`cascadeSphereOf`, `cascadeDrawBias`). */
const sphere = { depth: 0, radius: 0 }
const range = createCascadeRange()
const drawn = { constant: 0, slope: 0, maxSlope: 0 }

/**
 * A sun's cascades as last worked out (`workSunCascades`), `count` of them, each its sphere's depth and radius (centimetres), its tile's side and its tile's bias, with
 * what they were worked from (`asked`, `SUN_ASKED` words, `sunAsked`): the same settings, view, field, levels, resolution and biases give the same cascades, read here again
 * — the camera's place and axis enter none of them.
 */
interface SunCascades {
  readonly asked: Float64Array
  count: number
  depth: Float64Array
  radius: Float64Array
  side: Int32Array
  constant: Float64Array
  slope: Float64Array
  maxSlope: Float64Array
}
const heldCascades = new WeakMap<DenseSun, SunCascades>()
const SUN_ASKED = 19
/** What a sun's cascades are asked, worked before it is compared with what they were worked from. */
const sunAsking = new Float64Array(SUN_ASKED)

/** The held cascades of `sun`, made at its first frame. */
function heldCascadesOf(sun: DenseSun) {
  let held = heldCascades.get(sun)
  if (held) return held
  held = {
    asked: new Float64Array(SUN_ASKED).fill(NaN),
    count: 0,
    depth: new Float64Array(0),
    radius: new Float64Array(0),
    side: new Int32Array(0),
    constant: new Float64Array(0),
    slope: new Float64Array(0),
    maxSlope: new Float64Array(0),
  }
  heldCascades.set(sun, held)
  return held
}

/** Whether `held` was worked from what `sun`'s cascades are asked now, which it then holds. Every word is written into a scratch of doubles here, then compared in one loop:
 *  none is handed to a call, where a double the optimiser does not inline the call for is boxed. A light's own bias factor it names none of is the default it is drawn with. */
function sunAsked(
  held: SunCascades,
  sun: DenseSun,
  settings: SunCascadeSettings,
  camera: DenseCamera,
  view: ViewCascadeSettings,
  biases: DrawBiasSettings,
  maxCascadeResolution: number,
) {
  const now = sunAsking
  now[0] = settings.cascades
  now[1] = settings.exponent
  now[2] = settings.transitionFraction
  now[3] = settings.distance
  now[4] = view.distanceScale
  now[5] = view.maxCascades
  now[6] = view.transitionScale
  now[7] = view.near
  now[8] = camera.tanX
  now[9] = camera.tanY
  now[10] = sun.firstLevel
  now[11] = sun.levelCount
  now[12] = maxCascadeResolution
  now[13] = biases.shadowCsmDepthBias
  now[14] = biases.shadowCsmSlopeScaleDepthBias
  now[15] = biases.shadowCsmCaching ? 1 : 0
  now[16] = biases.shadowMaxSlopeScaleDepthBias
  // The light's own factors read off a record, never through `sun.user?.`, which would join a factor and nothing and box the factor.
  const user = sun.user ?? NO_USER_BIAS
  now[17] = user.bias ?? DEFAULT_SHADOW_BIAS
  now[18] = user.slope ?? DEFAULT_SHADOW_BIAS
  let same = true
  const asked = held.asked
  for (let i = 0; i < SUN_ASKED; i++)
    if (asked[i] !== now[i]) {
      asked[i] = now[i]!
      same = false
    }
  return same
}

/** `held` worked out again for `sun`: each cascade's sphere, the tile that holds its square and a page more in the clipmap level its texels fit, and its draw bias. */
function workSunCascades(
  held: SunCascades,
  sun: DenseSun,
  settings: SunCascadeSettings,
  camera: DenseCamera,
  view: ViewCascadeSettings,
  biases: DrawBiasSettings,
  maxCascadeResolution: number,
) {
  const n = cascadeCount(settings, view)
  if (held.depth.length < n) {
    held.depth = new Float64Array(n)
    held.radius = new Float64Array(n)
    held.side = new Int32Array(n)
    held.constant = new Float64Array(n)
    held.slope = new Float64Array(n)
    held.maxSlope = new Float64Array(n)
  }
  held.count = n
  for (let k = 0; k < n; k++) {
    cascadeSphereOf(settings, view, k, camera.tanX, camera.tanY, sphere, range)
    const level = sunLevelIndex(sphere.radius, maxCascadeResolution, sun.firstLevel, sun.levelCount)
    // A texel of the level spans 2^(absolute level + 2) centimetres over the map's texels; the tile holds the sphere's square and a page more for the page grid, at most the map.
    const texelCm = 2 ** (sun.firstLevel + level + 2) / VSM_LEVEL0_TEXELS
    held.depth[k] = sphere.depth
    held.radius[k] = sphere.radius
    held.side[k] = Math.min(
      tileSide((2 * sphere.radius) / texelCm + VSM_PAGE_TEXELS),
      VSM_LEVEL0_TEXELS,
    )
    cascadeDrawBias(sphere.radius * VSM_UNIT_PER_CM, biases, sun.user, maxCascadeResolution, drawn)
    held.constant[k] = drawn.constant
    held.slope[k] = drawn.slope
    held.maxSlope[k] = drawn.maxSlope
  }
}

/** The entries of a sun's cascades from rank `count`, and the count past them: each a sphere at its depth along the view's axis, in the cascade's own map, which has the
 *  geometry of the clipmap level its texels fit. The cascades are worked out again only once what they are worked from moves (`sunAsked`). */
function putSunCascades(
  words: Uint32Array,
  floats: Float32Array,
  count: number,
  sun: DenseSun,
  camera: DenseCamera,
  view: ViewCascadeSettings,
  biases: DrawBiasSettings,
  tiles: DenseTiles,
  maxCascadeResolution: number,
) {
  const settings = sun.settings ?? DEFAULT_SUN_CASCADES
  const held = heldCascadesOf(sun)
  if (!sunAsked(held, sun, settings, camera, view, biases, maxCascadeResolution))
    workSunCascades(held, sun, settings, camera, view, biases, maxCascadeResolution)
  const forward = camera.forward
  for (let k = 0; k < held.count; k++) {
    const mapId = sun.firstId + sun.levelCount + k
    const at = takeTile(tiles, mapId, 0, held.side[k]!, undefined)
    const bias = tileBias(tiles, at)
    bias.constant = held.constant[k]!
    bias.slope = held.slope[k]!
    bias.maxSlope = held.maxSlope[k]!
    tiles.maps[at]!.bias = bias
    const entry = entryWords(words, count, KIND_SPHERE, mapId, 0)
    if (entry < 0) continue
    count++
    const along = held.depth[k]! * VSM_UNIT_PER_CM
    floats[entry] = forward[0]! * along
    floats[entry + 1] = forward[1]! * along
    floats[entry + 2] = forward[2]! * along
    floats[entry + 3] = held.radius[k]! * VSM_UNIT_PER_CM
  }
  return count
}

/** The entries of a local light's maps from rank `count`, and the count past them: each whole at the mip its resolution fits. */
function putLocalMaps(
  words: Uint32Array,
  floats: Float32Array,
  count: number,
  light: DenseLocal,
  biases: DrawBiasSettings,
  tiles: DenseTiles,
) {
  if (!(light.resolution >= 1)) return count
  const mip = localMip(light.resolution)
  for (let face = 0; face < light.mapCount; face++) {
    const mapId = light.firstId + face
    const at = takeTile(tiles, mapId, mip, localTileSide(mip), light.noDynamic)
    // A spot light's map is biased at the draw, a point light's cube by its receivers.
    if (light.spot)
      tiles.maps[at]!.bias = spotDrawBias(mip, biases, light.user, tileBias(tiles, at))
    const entry = entryWords(words, count, KIND_WHOLE, mapId, mip)
    if (entry < 0) continue
    count++
    floats[entry] = floats[entry + 1] = floats[entry + 2] = floats[entry + 3] = 0
  }
  return count
}

/**
 * Writes the entries of the frame's classic maps into `words` (and `floats`, its view as floats) and returns their count: for each sun the cascades the view and the sun's
 * settings give, for each local light its maps. An orthographic view draws no cascade. `tiles` takes the tile each map needs in the atlas (`atlas/atlasPlan.ts`), written from its
 * first; `biases` the settings the casters' depth biases are made from, `cascadeResolution` the resolution the cascades are drawn at (`cascadeResolutionIn`; the setting's by default).
 */
export function writeDenseEntries(
  words: Uint32Array,
  floats: Float32Array,
  suns: readonly DenseSun[],
  locals: readonly DenseLocal[],
  camera: DenseCamera,
  view: ViewCascadeSettings,
  biases: DrawBiasSettings,
  tiles: DenseTiles = createDenseTiles(),
  cascadeResolution = biases.shadowMaxCsmResolution,
) {
  let count = 0
  tiles.count = 0
  if (camera.perspective)
    for (let i = 0; i < suns.length; i++)
      count = putSunCascades(
        words,
        floats,
        count,
        suns[i]!,
        camera,
        view,
        biases,
        tiles,
        cascadeResolution,
      )
  for (let i = 0; i < locals.length; i++)
    count = putLocalMaps(words, floats, count, locals[i]!, biases, tiles)
  return count
}

/** The view's near plane in the shadow settings' centimetres, from the engine's in the world's units. */
export const nearInCentimetres = (near: number) => near * VSM_CM_PER_UNIT
