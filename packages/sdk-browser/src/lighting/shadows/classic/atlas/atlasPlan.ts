import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import { sortStable } from '../../../../../../math/src/sequence/stableSort.ts'
import { PAGED_SHADOW_LEVEL0_TEXELS, PAGED_SHADOW_MIPS, PAGED_SHADOW_PAGE_TEXELS } from '../../pagedShadow/constants.ts'

/**
 * THE TILES OF THE CLASSIC DEPTH ATLAS (`shadowVirtualEnable` off): each map a frame draws takes one square tile of the atlas, placed by shelves (rows of equal-height tiles, the
 * tallest first). The words of the tile table the shaders read are written here: for the map's id, the tile's corner in the atlas, its side, and the mip of the map it holds. The corner of
 * the tile in the map itself (where its first texel lies in the map's own texels) is not known here: a cascade's tile follows its sphere, which only the GPU knows; the shaders
 * take it from the page rect the dense marking wrote in the words before the tile's (`ATLAS_RECT_WORDS`).
 */

/** The words a map holds in the atlas buffer: first the page rect the dense marking writes (`ATLAS_RECT_WORDS`, see `pagedShadowMarkDense`), then its tile: atlas corner (x | y << 16), side, mip,
 *  whether the map has a tile, its flags (`ATLAS_TILE_NO_DYNAMIC`), the atlas's width and height, the atlas it lies in (page), then the depth bias the draw gives the map
 *  (`DrawBias`, three floats). */
export const ATLAS_MAP_WORDS = 15
/** The words of a map's page rect: the complement of the first page's x and y, the last page's x and y; zero while no entry asks. */
const ATLAS_RECT_WORDS = 4
/** The tile's flag that leaves the movable casters' records out of the map (`shadowCachedCastFromMovable` off for a local light). */
export const ATLAS_TILE_NO_DYNAMIC = 1
/** The first word of map `mapId`'s tile in the atlas buffer. */
export const atlasTileAt = (mapId: number) => mapId * ATLAS_MAP_WORDS + ATLAS_RECT_WORDS

/** A map to give a tile: its id, the mip of the map the tile holds and the side of the tile in texels. */
export interface AtlasMap {
  readonly mapId: number
  readonly mip: number
  readonly side: number
  /** Leave the movable casters out of this map (`ATLAS_TILE_NO_DYNAMIC`). */
  readonly noDynamic?: boolean
  /** The depth bias the casters are drawn with in this map; none when absent. */
  readonly bias?: DrawBias
}

/**
 * The depth bias of a map's casters, applied where they are drawn (per vertex, from the vertex's normal against the light's axis): `constant` distance units, grown by `slope` times
 * the slope of the surface (held to `maxSlope`) as `constant * (1 + slope * surfaceSlope)`.
 */
export interface DrawBias {
  readonly constant: number
  readonly slope: number
  readonly maxSlope: number
}

/** The side of a tile that holds `texels` texels of a map, up to the page: tiles hold whole pages. */
export const tileSide = (texels: number) =>
  Math.max(1, ceilDiv(Math.max(texels, 1), PAGED_SHADOW_PAGE_TEXELS)) * PAGED_SHADOW_PAGE_TEXELS

/** The side of the tile of a local light's map drawn at `resolution` texels: the mip's own side (`localMip`) at most the map's. */
export const localTileSide = (mip: number) =>
  Math.max(PAGED_SHADOW_LEVEL0_TEXELS >> Math.min(mip, PAGED_SHADOW_MIPS - 1), PAGED_SHADOW_PAGE_TEXELS)

/** What `planAtlasIn` made: the tiles placed, those left out (a tile larger than an atlas can be: their ids from the first entry of `left`, `leftCount` of them), the
 *  atlases there are (pages) and the extent every one is drawn in. */
export interface AtlasPlan {
  readonly words: Uint32Array<ArrayBuffer>
  readonly placed: number
  readonly left: readonly number[]
  readonly leftCount: number
  readonly pages: number
  readonly width: number
  readonly height: number
}

/** A plan `planAtlasIn` writes again in place, with what it was planned from: a frame that asks the same tiles under the same limits reads it as it stands. */
export interface HeldAtlasPlan {
  words: Uint32Array<ArrayBuffer>
  /** `words` read as floats (the tiles' biases). */
  floats: Float32Array<ArrayBuffer>
  placed: number
  /** The ids of the tiles left out, written from the first entry by index and never shortened — a list emptied by `length = 0` gives its store back —, read to
   *  `leftCount`. */
  readonly left: number[]
  leftCount: number
  pages: number
  width: number
  height: number
  /** What it was planned from, its first `askedLength` words: the map count, the side and the atlases, then each tile's id, mip, side, flag and bias (`ASKED_TILE`
   *  words a tile, `askedAgain`). */
  asked: Float64Array
  askedLength: number
  /** The tiles in the order they are placed in, the tallest first, from the first entry: written by index and never shortened — a list cut to a count it drops by
   *  half gives its store back —, read to the count asked; past it, tiles of past plans, records their asker holds as well, as `sorting` holds. */
  readonly order: AtlasMap[]
  /** What that order is merged through (`sortStable`): grown to the most tiles a plan was asked, never shrunk, so a plan makes
   *  nothing to sort; it holds the tiles of past plans, records their asker holds as well (`DenseTiles.maps`). */
  readonly sorting: AtlasMap[]
}

/** A plan to write `planAtlasIn`'s into. */
export const createAtlasPlan = (): HeldAtlasPlan => ({
  words: new Uint32Array(0),
  floats: new Float32Array(0),
  placed: 0,
  left: [],
  leftCount: 0,
  pages: 0,
  width: 0,
  height: 0,
  asked: new Float64Array(0),
  askedLength: -1,
  order: [],
  sorting: [],
})

/** The size the atlases are held to (`atlasBudgetOf`): the most texels a side and the most atlases. */
export interface AtlasLimits {
  readonly side: number
  readonly pages: number
}

/** The words `asked` holds before the tiles (map count, side, atlases), then a tile's (id, mip, side, flag, whether it is biased, its three bias words). */
const ASKED_HEAD = 3
const ASKED_TILE = 8

/** What a plan is asked, worked before it is compared with what it was planned from (`askedAgain`). */
let asking = new Float64Array(0)

/**
 * Writes what a plan of the first `count` of `maps` under `limits` is asked into `into.asked`, and says whether it was asked so already. Every word is written into a
 * scratch of doubles here, then compared in one loop: none is handed to a call, where a double the optimiser does not inline the call for is boxed.
 */
function askedAgain(
  into: HeldAtlasPlan,
  maps: readonly AtlasMap[],
  count: number,
  mapCount: number,
  limits: AtlasLimits,
) {
  const length = ASKED_HEAD + count * ASKED_TILE
  if (asking.length < length) asking = new Float64Array(Math.max(length, 2 * asking.length))
  const now = asking
  now[0] = mapCount
  now[1] = limits.side
  now[2] = limits.pages
  for (let i = 0, at = ASKED_HEAD; i < count; i++, at += ASKED_TILE) {
    const map = maps[i]!
    const bias = map.bias
    now[at] = map.mapId
    now[at + 1] = map.mip
    now[at + 2] = map.side
    now[at + 3] = map.noDynamic ? 1 : 0
    now[at + 4] = bias ? 1 : 0
    now[at + 5] = bias ? bias.constant : 0
    now[at + 6] = bias ? bias.slope : 0
    now[at + 7] = bias ? bias.maxSlope : 0
  }
  // A plan whose words were grown was asked nothing it could be compared with.
  let same = into.askedLength === length
  if (into.asked.length < length) {
    into.asked = new Float64Array(now.length)
    same = false
  }
  const asked = into.asked
  for (let i = 0; i < length; i++)
    if (asked[i] !== now[i]) {
      asked[i] = now[i]!
      same = false
    }
  into.askedLength = length
  return same
}

/** Whether `a` is placed after `b`: the taller first, of two as tall the lower id. */
const placedAfter = (a: AtlasMap, b: AtlasMap) =>
  a.side < b.side || (a.side === b.side && a.mapId > b.mapId)

/** `placedAfter` as the sort reads it: below zero where `a` is placed before `b`, zero for two placed alike. */
const placingCompare = (a: AtlasMap, b: AtlasMap) =>
  placedAfter(b, a) ? -1 : placedAfter(a, b) ? 1 : 0

/** The first `count` of `maps` into the first `count` entries of `order`, sorted as they are placed (`placedAfter`), two placed alike in their order in `maps`:
 *  merged through `sorting` (`sortStable`), n log n comparisons and nothing made once `sorting` has grown — where an insertion sort
 *  made nothing but compared n² / 4 pairs, some 360,000 for the 1,200 tiles of 200 shadowed point lights, at every frame the plan
 *  changes, which is every frame the camera moves. */
function placingOrder(
  order: AtlasMap[],
  sorting: AtlasMap[],
  maps: readonly AtlasMap[],
  count: number,
) {
  for (let i = 0; i < count; i++) order[i] = maps[i]!
  sortStable(order, count, placingCompare, sorting)
}

/**
 * Places the first `count` of `maps` in at most `limits.pages` atlases of at most `limits.side` texels a side: the tallest first, along rows, a row as high as its first tile,
 * an atlas filled before the next is opened, as the reference opens a new atlas when a shadow finds no room in the last. The buffer has `mapCount` rows of `ATLAS_MAP_WORDS` (a
 * map's id its row, the page rect zero and the tile all zero where it has none). Every atlas is drawn in the extent of the widest and the highest, so the tiles carry one size.
 * Written into `into`, which is left as it stands while it was planned from the same tiles and limits. The limits are handed as their record: a number of atlases without a
 * bound is no small integer, which a call boxes.
 */
export function planAtlasIn(
  maps: readonly AtlasMap[],
  count: number,
  mapCount: number,
  limits: AtlasLimits,
  into: HeldAtlasPlan,
): AtlasPlan {
  if (askedAgain(into, maps, count, mapCount, limits)) return into
  clearWords(into, mapCount)
  const { words, floats, order, sorting, left } = into
  placingOrder(order, sorting, maps, count)
  cursor.page = cursor.x = cursor.y = cursor.rowHeight = cursor.width = cursor.height = 0
  let placed = 0,
    leftCount = 0
  for (let i = 0; i < count; i++) {
    const map = order[i]!
    if (map.side > limits.side || map.mapId >= mapCount || !roomFor(map, limits)) {
      left[leftCount++] = map.mapId
      continue
    }
    writeTile(words, floats, map)
    placed++
  }
  // Every tile carries the extent the atlases are drawn in, which the vertex stage maps to the target's clip space by.
  for (let i = 0; i < count; i++) {
    const at = atlasTileAt(order[i]!.mapId)
    if (words[at + 3]) {
      words[at + 5] = cursor.width
      words[at + 6] = cursor.height
    }
  }
  into.placed = placed
  into.leftCount = leftCount
  into.pages = placed ? cursor.page + 1 : 0
  into.width = cursor.width
  into.height = cursor.height
  return into
}

/** The plan's words for `mapCount` maps, zero: its own rewritten where they are as many, made anew where not. */
function clearWords(into: HeldAtlasPlan, mapCount: number) {
  const size = mapCount * ATLAS_MAP_WORDS
  if (into.words.length === size) into.words.fill(0)
  else {
    into.words = new Uint32Array(size)
    into.floats = new Float32Array(into.words.buffer)
  }
}

/** Where a plan's next tile goes, written as its tiles are placed (`planAtlasIn`): its atlas, its corner and its row's height, and
 *  the extent of the widest and the highest row so far. */
const cursor = { page: 0, x: 0, y: 0, rowHeight: 0, width: 0, height: 0 }

/** Whether `map` finds room under `limits`, the cursor taken there: a new row if this one is full, a new atlas if that is. Taken only
 *  once there is room, so a map left out moves nothing: the memory affording no atlas more, this map and the smaller ones after it
 *  are left out. */
function roomFor(map: AtlasMap, limits: AtlasLimits) {
  const limit = limits.side
  let nx = cursor.x
  let ny = cursor.y
  let nRow = cursor.rowHeight
  let nPage = cursor.page
  if (nx + map.side > limit) {
    ny += nRow
    nx = 0
    nRow = 0
  }
  if (ny + map.side > limit) {
    if (nPage + 1 >= limits.pages) return false
    nPage++
    nx = ny = nRow = 0
  }
  cursor.x = nx
  cursor.y = ny
  cursor.rowHeight = nRow === 0 ? map.side : nRow
  cursor.page = nPage
  return true
}

/** `map`'s tile written at the cursor into the plan's `words` and `floats`, the cursor moved past it. */
function writeTile(words: Uint32Array, floats: Float32Array, map: AtlasMap) {
  const at = atlasTileAt(map.mapId)
  words[at] = (cursor.x | (cursor.y << 16)) >>> 0
  words[at + 1] = map.side
  words[at + 2] = map.mip
  words[at + 3] = 1
  words[at + 4] = map.noDynamic ? ATLAS_TILE_NO_DYNAMIC : 0
  words[at + 7] = cursor.page
  floats[at + 8] = map.bias?.constant ?? 0
  floats[at + 9] = map.bias?.slope ?? 0
  floats[at + 10] = map.bias?.maxSlope ?? 0
  cursor.x += map.side
  cursor.width = Math.max(cursor.width, cursor.x)
  cursor.height = Math.max(cursor.height, cursor.y + cursor.rowHeight)
}
