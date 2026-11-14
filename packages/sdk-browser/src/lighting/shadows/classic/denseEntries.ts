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
import {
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

/** The sphere and the range a cascade's entry is written from (`cascadeSphereOf`). */
const sphere = { depth: 0, radius: 0 }
const range = createCascadeRange()

/** The entries of a sun's cascades from rank `count`, and the count past them: each a sphere at its depth along the view's axis, in the cascade's own map, which has the
 *  geometry of the clipmap level its texels fit. */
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
  for (let k = 0, n = cascadeCount(settings, view); k < n; k++) {
    cascadeSphereOf(settings, view, k, camera.tanX, camera.tanY, sphere, range)
    const level = sunLevelIndex(sphere.radius, maxCascadeResolution, sun.firstLevel, sun.levelCount)
    const along = sphere.depth * VSM_UNIT_PER_CM
    // A texel of the level spans 2^(absolute level + 2) centimetres over the map's texels; the tile holds the sphere's square and a page more for the page grid.
    const texelCm = 2 ** (sun.firstLevel + level + 2) / VSM_LEVEL0_TEXELS
    const mapId = sun.firstId + sun.levelCount + k
    // The tile holds the sphere's square and a page more, at most the map.
    const side = Math.min(
      tileSide((2 * sphere.radius) / texelCm + VSM_PAGE_TEXELS),
      VSM_LEVEL0_TEXELS,
    )
    const at = takeTile(tiles, mapId, 0, side, undefined)
    tiles.maps[at]!.bias = cascadeDrawBias(
      sphere.radius * VSM_UNIT_PER_CM,
      biases,
      sun.user,
      maxCascadeResolution,
      tileBias(tiles, at),
    )
    const entry = entryWords(words, count, KIND_SPHERE, mapId, 0)
    if (entry < 0) continue
    count++
    floats[entry] = camera.forward[0]! * along
    floats[entry + 1] = camera.forward[1]! * along
    floats[entry + 2] = camera.forward[2]! * along
    floats[entry + 3] = sphere.radius * VSM_UNIT_PER_CM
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
