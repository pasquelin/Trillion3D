import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { SAMPLED_TILE_MODES, SAMPLED_TILE_SIZE } from './parameters.ts'

/** The threads along an edge of a group of every kernel of the sampled lighting. */
export const SAMPLED_GROUP = 8

/** Words of one visible light set of a tile of the hash, of one hidden set, and so of the pair a tile holds. */
export const VISIBLE_HASH_WORDS = 4
export const HIDDEN_HASH_WORDS = 2
const TILE_HASH_WORDS = VISIBLE_HASH_WORDS + HIDDEN_HASH_WORDS

/** The words of one dispatch's arguments: three groups counts. */
const DISPATCH_ARGS_WORDS = 3

/** The sizes of an image of the sampled lighting: the view, the tiles of the classification, the downsampled view and its tiles, and
 *  the samples. */
export interface SampledGeometry {
  readonly view: readonly [number, number]
  /** The tiles of the view, and of the downsampled view. */
  readonly tiles: readonly [number, number]
  readonly downsample: readonly [number, number]
  readonly downsampledView: readonly [number, number]
  readonly downsampledTiles: readonly [number, number]
  readonly samplesPerPixel: readonly [number, number]
  /** The texels of the samples' textures: the downsampled view times the samples of a pixel. */
  readonly sampleView: readonly [number, number]
  /** The words a mode's list of tiles holds: the most tiles either grid has. */
  readonly tileListStride: number
}

/** A geometry written in place (`writeSampledGeometry`): a view's, read again at each of its images. */
export interface SampledGeometryRecord extends SampledGeometry {
  readonly view: [number, number]
  readonly tiles: [number, number]
  downsample: readonly [number, number]
  readonly downsampledView: [number, number]
  readonly downsampledTiles: [number, number]
  samplesPerPixel: readonly [number, number]
  readonly sampleView: [number, number]
  tileListStride: number
}

/** A geometry of no image, to be written (`writeSampledGeometry`). */
export const createSampledGeometry = (): SampledGeometryRecord => ({
  view: [0, 0],
  tiles: [0, 0],
  downsample: [1, 1],
  downsampledView: [0, 0],
  downsampledTiles: [0, 0],
  samplesPerPixel: [1, 1],
  sampleView: [0, 0],
  tileListStride: 0,
})

/** The geometry of an image of `width` × `height` pixels downsampled by `downsample`, `samples` to a
 *  downsampled pixel, written into `into`: nothing made. */
export function writeSampledGeometry(
  into: SampledGeometryRecord,
  width: number,
  height: number,
  downsample: readonly [number, number],
  samples: readonly [number, number],
) {
  const { view, tiles, downsampledView, downsampledTiles, sampleView } = into
  view[0] = width
  view[1] = height
  tiles[0] = ceilDiv(width, SAMPLED_TILE_SIZE)
  tiles[1] = ceilDiv(height, SAMPLED_TILE_SIZE)
  downsampledView[0] = ceilDiv(width, downsample[0])
  downsampledView[1] = ceilDiv(height, downsample[1])
  downsampledTiles[0] = ceilDiv(downsampledView[0], SAMPLED_TILE_SIZE)
  downsampledTiles[1] = ceilDiv(downsampledView[1], SAMPLED_TILE_SIZE)
  sampleView[0] = downsampledView[0] * samples[0]
  sampleView[1] = downsampledView[1] * samples[1]
  into.downsample = downsample
  into.samplesPerPixel = samples
  into.tileListStride = Math.max(tiles[0] * tiles[1], downsampledTiles[0] * downsampledTiles[1])
  return into
}

/** The geometry of an image of `width` × `height` pixels downsampled by `downsample`, `samples` to a downsampled pixel. */
export const sampledGeometry = (
  width: number,
  height: number,
  downsample: readonly [number, number],
  samples: readonly [number, number],
): SampledGeometry =>
  writeSampledGeometry(createSampledGeometry(), width, height, downsample, samples)

/** The samples of a downsampled pixel, in all. */
export const samplesOfPixel = (g: SampledGeometry) => g.samplesPerPixel[0] * g.samplesPerPixel[1]

/** The tiles of the hash: one per tile of the view, whatever the downsample, as the hash tile is eight pixels of the view. */
const hashTileCount = (g: SampledGeometry) => g.tiles[0] * g.tiles[1]

/** The words the guide buffer of an image holds: every tile's visible set then its hidden set (the hash of the lights seen and
 *  not seen), then the ratio of each light's power to its power last image (`lights` of them), then the rank each light had in the image before plus one (`lights` more). */
export const guideWords = (g: SampledGeometry, lights: number) =>
  hashTileCount(g) * TILE_HASH_WORDS + 2 * lights

/** Where the hidden sets and the ratios start in the guide buffer, in words (the visible sets at 0):
 *  numbers, nothing made. */
export const guideHiddenAt = (g: SampledGeometry) => hashTileCount(g) * VISIBLE_HASH_WORDS
export const guideRatiosAt = (g: SampledGeometry) => hashTileCount(g) * TILE_HASH_WORDS

/** Where the ranks the lights had in the image before start in the guide buffer, in words: right after the `lights` ratios. */
export const ranksAt = (g: SampledGeometry, lights: number) => guideRatiosAt(g) + lights

/** The words of the tile lists (a list a mode, the tiles of the grid in each) and the bytes of the arguments of the indirect dispatches. */
export const tileListWords = (g: SampledGeometry) => SAMPLED_TILE_MODES * g.tileListStride
export const tileArgsBytes = () => SAMPLED_TILE_MODES * DISPATCH_ARGS_WORDS * 4
/** Where the arguments of the dispatch over `mode`'s tiles start, in bytes. */
export const tileArgsAt = (mode: number) => mode * DISPATCH_ARGS_WORDS * 4
