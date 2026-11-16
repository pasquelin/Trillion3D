import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { clamp, clampLowWins } from '../../../../math/src/scalar/reals.ts'
import { HAIR_STRANDS_RULES as RULES } from '../../../../sdk-core/src/contracts/hairStrandsOptions.ts'
import { HAIR_TILE_CHUNK } from './rasterLimits.ts'

/** The settings of the compute raster (`hairVisibilityNaiveRaster`, `hairVisibilityTileCompaction`, `hairVisibilityClassification`, the sizes of
 *  its tiles and the number of groups of each of its passes): the project's, read each image. */
export interface HairRasterSettings {
  naive: boolean
  tileCompaction: boolean
  classification: boolean
  tileSize: number
  maxTiles: number
  numClassifiers: number
  numBinners: number
  numRasterizers: number
  numRasterizersNaive: number
}

/** The settings a project that sets none has: the reference's. */
export const HAIR_RASTER_DEFAULTS: HairRasterSettings = {
  naive: RULES.hairVisibilityNaiveRaster.default,
  tileCompaction: RULES.hairVisibilityTileCompaction.default,
  classification: RULES.hairVisibilityClassification.default,
  tileSize: RULES.hairVisibilityComputeRasterTileSize.default,
  maxTiles: RULES.hairVisibilityComputeRasterMaxTiles.default,
  numClassifiers: RULES.hairVisibilityNumClassifiers.default,
  numBinners: RULES.hairVisibilityComputeRasterNumBinners.default,
  numRasterizers: RULES.hairVisibilityComputeRasterNumRasterizers.default,
  numRasterizersNaive: RULES.hairVisibilityComputeRasterNumRasterizersNaive.default,
}

/** @internal The lists the raster takes its segments from: the software share of the classification, its hardware share, or every segment
 *  (the values of the shader's `LIST`). */
export const HAIR_LIST_SOFTWARE = 0
/** @internal Read by binnedRaster.test.ts. */
export const HAIR_LIST_HARDWARE = 1
/** @internal Read by binnedRaster.test.ts. */
export const HAIR_LIST_ALL = 2
export type HairRasterList =
  typeof HAIR_LIST_SOFTWARE | typeof HAIR_LIST_HARDWARE | typeof HAIR_LIST_ALL

/**
 * WHAT THE COMPUTE RASTER RUNS, from its settings. The segments are drawn by the tiled raster (they are binned into the tiles of the image they
 * reach, the tiles optionally compacted, each tile then drawn by a group) unless `naive`, which draws them a thread a segment. With the
 * classification the segments are first split in two lists, the small ones (the software share) and the larger ones (the hardware share): the
 * larger ones are drawn a thread a segment, the group that follows sharing the largest, and the small ones by the tiled raster, or by the
 * naive one with `naive`. Without it every segment goes the one way.
 */
export interface HairRasterPlan {
  /** The lists drawn a thread a segment, in order. */
  readonly naive: readonly HairRasterList[]
  /** Whether the tiled raster draws the segments (from the software list with the classification, else all). */
  readonly tiles: boolean
  readonly compaction: boolean
  readonly classification: boolean
}

/** A plan written in place (`hairRasterPlan`'s `into`). */
export interface HairRasterPlanRecord extends HairRasterPlan {
  readonly naive: HairRasterList[]
  tiles: boolean
  compaction: boolean
  classification: boolean
}

/** A plan that draws nothing yet, to be written (`hairRasterPlan`). */
export const blankRasterPlan = (): HairRasterPlanRecord => ({
  naive: [],
  tiles: false,
  compaction: false,
  classification: false,
})

/** The plan of `settings`, written into `into` (an image's record: its list rewritten in place, nothing made while the settings
 *  stand) or a plan of its own. */
export function hairRasterPlan(
  { naive, tileCompaction, classification }: HairRasterSettings,
  into: HairRasterPlanRecord = blankRasterPlan(),
): HairRasterPlan {
  const tiles = !naive
  const lists = into.naive
  let count = 0
  if (classification) {
    lists[count++] = HAIR_LIST_HARDWARE
    if (naive) lists[count++] = HAIR_LIST_SOFTWARE
  } else if (naive) lists[count++] = HAIR_LIST_ALL
  lists.length = count
  into.tiles = tiles
  into.compaction = tiles && tileCompaction
  into.classification = classification
  return into
}

/** A copy of `plan` its programs keep, which the image's plan is compared with (`sameRasterPlan`). */
export const copyRasterPlan = (plan: HairRasterPlan): HairRasterPlan => ({
  naive: plan.naive.slice(),
  tiles: plan.tiles,
  compaction: plan.compaction,
  classification: plan.classification,
})

/** Whether `a` and `b` pick the same programs: compared field by field, making nothing. */
export function sameRasterPlan(a: HairRasterPlan, b: HairRasterPlan) {
  if (
    a.tiles !== b.tiles ||
    a.compaction !== b.compaction ||
    a.classification !== b.classification ||
    a.naive.length !== b.naive.length
  )
    return false
  for (let at = 0; at < a.naive.length; at++) if (a.naive[at] !== b.naive[at]) return false
  return true
}

/** `value` rounded down, then held between `least` and `most`. */
export const clampInt = (value: number, least: number, most: number) =>
  clamp(Math.floor(value), least, most)

/** The most tiles the raster may keep, and the most groups of each pass (the reference's bounds). */
export const HAIR_RASTER_BOUNDS = {
  tileSize: [8, 32],
  maxTiles: [1024, 262144],
  numClassifiers: [1, 256],
  numBinners: [1, 256],
  numRasterizers: [1, 1024],
  numRasterizersNaive: [1, 1024],
} as const

/** The sizes of what the compute raster works over for an image of `size`: its tile grid, the room of its buffers (held to what one binding of
 *  the device may be), and the groups of its passes. */
export interface HairRasterGeometry {
  readonly tileSize: number
  readonly shift: number
  readonly cells: readonly [number, number]
  readonly maxTiles: number
  readonly binners: number
  readonly rasterizers: number
  readonly rasterizersNaive: number
  readonly classifiers: number
  /** The words of each buffer: the grid, the tiles' words, their segments, and the list of the classified segments. */
  readonly gridWords: number
  readonly tileWords: number
  readonly primWords: number
  readonly listWords: number
  /** The room of the list of the classified segments (the most control points of an instance). */
  readonly listSize: number
}

/** A geometry written in place (`hairRasterGeometry`'s `into`): the one an image writes, held from image to image. */
export type HeldRasterGeometry = {
  -readonly [K in keyof HairRasterGeometry]: K extends 'cells' ? [number, number] : number
}

/** A geometry of nothing yet, every field of its kind from its making: what `hairRasterGeometry` writes into. */
export const blankRasterGeometry = (): HeldRasterGeometry => ({
  tileSize: 0,
  shift: 0,
  cells: [0, 0],
  maxTiles: 0,
  binners: 0,
  rasterizers: 0,
  rasterizersNaive: 0,
  classifiers: 0,
  gridWords: 0,
  tileWords: 0,
  primWords: 0,
  listWords: 0,
  listSize: 0,
})

/** The geometry of the compute raster for an image of `size` and the instance of most `points`, written into `into` (a geometry of its
 *  own by default) and handed back: an image that holds its record makes nothing, the bounds read by index rather than spread into a call. */
export function hairRasterGeometry(
  settings: HairRasterSettings,
  plan: HairRasterPlan,
  size: readonly [number, number],
  points: number,
  bindingBytes: number,
  into: HeldRasterGeometry = blankRasterGeometry(),
): HairRasterGeometry {
  const B = HAIR_RASTER_BOUNDS
  // The tiles are squares of a power of two: the reference runs only the one size, the groups of threads cover any up to 32 by 32.
  const shift = Math.floor(Math.log2(clampInt(settings.tileSize, B.tileSize[0], B.tileSize[1])))
  const tileSize = 2 ** shift
  const cellsX = ceilDiv(size[0], tileSize),
    cellsY = ceilDiv(size[1], tileSize)
  const cellCount = cellsX * cellsY
  const room = Math.floor(bindingBytes / 4)
  const maxTiles = clampLowWins(
    clampInt(settings.maxTiles, B.maxTiles[0], B.maxTiles[1]),
    1,
    Math.floor(room / HAIR_TILE_CHUNK),
  )
  const binners = clampLowWins(
    clampInt(settings.numBinners, B.numBinners[0], B.numBinners[1]),
    1,
    Math.floor((room / cellCount - 1) / 5),
  )
  const listSize = plan.classification ? Math.max(points, 1) : 1
  into.tileSize = tileSize
  into.shift = shift
  into.cells[0] = cellsX
  into.cells[1] = cellsY
  into.maxTiles = maxTiles
  into.binners = binners
  into.rasterizers = clampInt(settings.numRasterizers, B.numRasterizers[0], B.numRasterizers[1])
  into.rasterizersNaive = clampInt(
    settings.numRasterizersNaive,
    B.numRasterizersNaive[0],
    B.numRasterizersNaive[1],
  )
  into.classifiers = clampInt(settings.numClassifiers, B.numClassifiers[0], B.numClassifiers[1])
  into.gridWords = plan.tiles ? cellCount * (1 + 5 * binners) : 1
  into.tileWords = plan.tiles ? 4 + 4 * maxTiles : 1
  into.primWords = plan.tiles ? maxTiles * HAIR_TILE_CHUNK : 1
  into.listWords = 2 + listSize
  into.listSize = listSize
  return into
}

/** The words of the parameters block (`TileParams` in the shader) for an image of `size`. */
export function writeHairRasterParams(
  words: Uint32Array,
  geometry: HairRasterGeometry,
  plan: HairRasterPlan,
  size: readonly [number, number],
) {
  words[0] = size[0]
  words[1] = size[1]
  words[2] = plan.tiles ? geometry.cells[0] : 0
  words[3] = plan.tiles ? geometry.cells[1] : 0
  words[4] = geometry.shift
  words[5] = geometry.tileSize
  words[6] = geometry.binners
  words[7] = geometry.rasterizers
  words[8] = geometry.rasterizersNaive
  words[9] = geometry.classifiers
  words[10] = geometry.maxTiles
  words[11] = geometry.listSize
}
export const HAIR_RASTER_PARAM_WORDS = 12
