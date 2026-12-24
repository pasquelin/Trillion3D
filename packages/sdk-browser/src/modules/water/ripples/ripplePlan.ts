import { boxPointDistance } from '../../../../../math/src/geometry/boxDistance.ts'
import { frustumExcludesBox } from '../../../../../math/src/geometry/frustum/box.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'
import { carriedBy, onWorldTime, type WaterItem } from '../waterWaves.ts'
import { type RIPPLE_FIELDS, RIPPLE_RATIO, RIPPLE_TURNS, RIPPLE_WATERS } from './layout.ts'

/** The ripples of an image: metres across the near layer's tile, the root mean square of their slope, the metres a second
 *  they slide at and the time of the water that carries them, simulated seconds. */
export interface Ripples {
  tile: number
  strength: number
  speed: number
  time: number
}

/** Metres past the reach of a water's crests its fragments may still lie: the rounding of a far world. */
const SLACK = 0.05

/** The time of the water `items` draw: their world's where one of them runs on it, else the latest of the surfaces the
 *  page made; none where nothing carries any. */
export function rippleTime(items: readonly WaterItem[]) {
  let time: number | undefined, world: number | undefined
  for (let k = 0; k < items.length; k++) {
    const water = carriedBy(items[k]!)
    if (!water) continue
    if (world === undefined && onWorldTime(items[k]!, water)) world = water._drawnTime
    if (!(water._drawnTime <= time!)) time = water._drawnTime
  }
  return world ?? time
}

/** The point of a tile's width `width` a layer turned by `turn` is read at for the point `(x, z)`, after it slid `slid`
 *  metres: a fraction of the tile, along it into `out[at]` and across it after. Taken in doubles, so that neither a far
 *  world nor a long run costs the slide its millimetres. */
function writeLayer(
  out: Float32Array,
  at: number,
  turn: number,
  width: number,
  slid: number,
  x: number,
  z: number,
) {
  const along = (x * Math.cos(turn) + z * Math.sin(turn) - slid) / width,
    across = (z * Math.cos(turn) - x * Math.sin(turn)) / width
  out[at] = along - Math.floor(along)
  out[at + 1] = across - Math.floor(across)
}

/** Writes where the two layers are read at the point `(x, z)`, four floats at `at`. A long wave outruns a short one, by the
 *  root of their widths, as waves of deep water do. */
export function writeRippleSlide(
  out: Float32Array,
  at: number,
  { tile, speed, time }: Ripples,
  x = 0,
  z = 0,
) {
  const slid = speed * time
  writeLayer(out, at, RIPPLE_TURNS[0], tile, slid, x, z)
  writeLayer(
    out,
    at + 2,
    RIPPLE_TURNS[1],
    tile / RIPPLE_RATIO,
    slid / Math.sqrt(RIPPLE_RATIO),
    x,
    z,
  )
}

/** Where the words of a layout hold the ripples (`RIPPLE_FIELDS`). */
export type RipplePlaces = { readonly [Name in (typeof RIPPLE_FIELDS)[number][0]]: number }

/** The places a view gives its waters: the rest level of each, and how far its crests reach from it, below zero for an
 *  empty one. Kept from an image to the next. */
export interface RippleWaters {
  readonly levels: Float32Array
  readonly reaches: Float32Array
}
export const rippleWaters = (): RippleWaters => ({
  levels: new Float32Array(RIPPLE_WATERS),
  reaches: new Float32Array(RIPPLE_WATERS).fill(-1),
})

/** What a water that waves is nearer by than any flat one, metres. */
const WAVED = 1e15
/** The share of its distance a water that has a place is ranked by, and the metres it is nearer: another takes the place
 *  once it is clearly nearer, so that a camera that trembles between two moves none. */
const KEPT_SHARE = 0.75,
  KEPT_NEARER = 0.5

/** The rank of a water `away` metres from the eye that has a place. */
export const keptRank = (away: number) => away * KEPT_SHARE - KEPT_NEARER

/** The waters an image ranks, nearest first (`rankWaters`). */
const ranked = rippleWaters(),
  ranks = new Float64Array(RIPPLE_WATERS),
  kept = new Uint8Array(RIPPLE_WATERS)

/** The place `held` gives the water at `level`, −1 for none. */
function placeOf(held: RippleWaters, level: number, reach: number) {
  for (let i = 0; i < RIPPLE_WATERS; i++)
    if (held.reaches[i] === reach && held.levels[i] === level) return i
  return -1
}

/** Ranks the water at `level` among the nearest ones, by `rank`: once, at its least. */
function rankWater(level: number, reach: number, rank: number) {
  let at = placeOf(ranked, level, reach)
  if (at < 0) at = RIPPLE_WATERS - 1
  if (rank >= ranks[at]!) return
  for (; at > 0 && ranks[at - 1]! > rank; at--) {
    ranks[at] = ranks[at - 1]!
    ranked.levels[at] = ranked.levels[at - 1]!
    ranked.reaches[at] = ranked.reaches[at - 1]!
  }
  ranks[at] = rank
  ranked.levels[at] = level
  ranked.reaches[at] = reach
}

/** Gives the places of `held` to the waters of `items` the view of `cam` shows: those that wave first, then the nearest.
 *  A water that keeps its place keeps the very same one. */
function placeWaters(
  held: RippleWaters,
  items: readonly WaterItem[],
  { eye, planes }: Pick<EngineCamera, 'eye' | 'planes'>,
) {
  ranks.fill(Infinity)
  ranked.reaches.fill(-1)
  for (let k = 0; k < items.length; k++) {
    const water = carriedBy(items[k]!)
    if (!water) continue
    const box = items[k]!.bounds!,
      far = water.crest + SLACK
    if (
      frustumExcludesBox(
        planes,
        box[0]! - far,
        box[1]! - far,
        box[2]! - far,
        box[3]! + far,
        box[4]! + far,
        box[5]! + far,
      )
    )
      continue
    const level = Math.fround(water.level),
      reach = Math.fround(far)
    let rank = boxPointDistance(box, 0, eye[0]!, eye[1]!, eye[2]!)
    if (placeOf(held, level, reach) >= 0) rank = keptRank(rank)
    rankWater(level, reach, water.crest > 0 ? rank - WAVED : rank)
  }
  kept.fill(0)
  for (let i = 0; i < RIPPLE_WATERS; i++) {
    const at = held.reaches[i]! < 0 ? -1 : placeOf(ranked, held.levels[i]!, held.reaches[i]!)
    if (at < 0) held.reaches[i] = -1
    else kept[at] = 1
  }
  for (let at = 0, free = 0; at < RIPPLE_WATERS; at++) {
    if (kept[at] || ranks[at] === Infinity) continue
    while (held.reaches[free]! >= 0) free++
    held.levels[free] = ranked.levels[at]!
    held.reaches[free] = ranked.reaches[at]!
  }
}

/** Writes the ripples of the waters of `items` (`writeHeldRipples`), the few the view of `cam` gives a place in `held`
 *  (`placeWaters`). */
export function writeRipples(
  out: Float32Array,
  R: RipplePlaces,
  ripples: Ripples,
  items: readonly WaterItem[],
  held: RippleWaters,
  cam: Pick<EngineCamera, 'eye' | 'planes'>,
) {
  placeWaters(held, items, cam)
  writeHeldRipples(out, R, ripples, held)
}

/** Writes the ripples into words, at `R`: the slide, and the rest levels of the waters `held` gives a place, each with how
 *  far its crests reach from it. */
export function writeHeldRipples(
  out: Float32Array,
  R: RipplePlaces,
  ripples: Ripples,
  held: RippleWaters,
) {
  writeRippleSlide(out, R.rippleSlide, ripples)
  out[R.ripplePerMetre] = 1 / ripples.tile
  out[R.rippleStrength] = ripples.strength
  // No height lies under a reach below zero from any level.
  for (let k = 0; k < RIPPLE_WATERS; k++) {
    const empty = held.reaches[k]! < 0
    out[R.rippleLevels + k] = empty ? 0 : held.levels[k]!
    out[R.rippleReaches + k] = held.reaches[k]!
  }
}
