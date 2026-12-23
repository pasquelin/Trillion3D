import { carriedBy, type WaterItem } from '../waterWaves.ts'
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

/** The time of the water `items` draw: the latest of what carries them, whose clocks are the simulation's; none where
 *  nothing carries any. */
export function rippleTime(items: readonly WaterItem[]) {
  let time: number | undefined
  for (let k = 0; k < items.length; k++) {
    const water = carriedBy(items[k]!)
    if (water && !(water.time <= time!)) time = water.time
  }
  return time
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

/** Writes the ripples into words, at `R`: the slide, and the rest levels of the water they lie on, each with how far
 *  its crests reach from it — the first few levels of the drawn items, no more than a world has. */
export function writeRipples(
  out: Float32Array,
  R: RipplePlaces,
  ripples: Ripples,
  items: readonly WaterItem[],
) {
  writeRippleSlide(out, R.rippleSlide, ripples)
  out[R.ripplePerMetre] = 1 / ripples.tile
  out[R.rippleStrength] = ripples.strength
  // No height lies under a reach below zero from any level.
  for (let k = 0; k < RIPPLE_WATERS; k++) {
    out[R.rippleLevels + k] = 0
    out[R.rippleReaches + k] = -1
  }
  let count = 0
  for (let k = 0; k < items.length && count < RIPPLE_WATERS; k++) {
    const water = carriedBy(items[k]!)
    if (!water) continue
    const level = Math.fround(water.level),
      reach = Math.fround(water.crest + SLACK)
    let known = false
    for (let i = 0; i < count; i++)
      known ||= out[R.rippleLevels + i] === level && out[R.rippleReaches + i] === reach
    if (known) continue
    out[R.rippleLevels + count] = level
    out[R.rippleReaches + count++] = reach
  }
}
