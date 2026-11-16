import { toHalf } from '../../../../../math/src/float/half.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { PROFILE_SIDE } from '../profileCodec.ts'
import type { Photometry } from './iesRead.ts'

/**
 * THE CANDELA GRID OF A PROFILE RESAMPLED INTO THE PROFILE'S SQUARE TEXTURE, by the rules of the compiler's own
 * (`asset-compiler-rust/src/light_profile/grid.rs`). Texel `(x, y)` is the direction at vertical angle `x / SIDE × 180°` and horizontal
 * angle `y / SIDE × 360°`; its value is the candela there, interpolated bilinearly in the grid's own angles, divided by the greatest
 * candela of the file. Rows are horizontal angles, the file's symmetry (one plane, a quadrant, a half) unfolding them. All of it in
 * single precision (`f`), the texel rounded to the nearest even half-float.
 */

const f = Math.fround
const RAD_TO_DEG = f(180 / f(Math.PI))
const DEG_TO_RAD = f(f(Math.PI) / 180)
/** Two angles closer than this are one: the position between them is the first's. */
const ANGLE_EPSILON = f(0.0001)

/** `a + (b − a) · t`, in single precision. */
const lerp = (a: number, b: number, t: number) => f(a + f(f(b - a) * t))

/** Where `value` falls among the ascending `sorted` angles: the index of the angle at or below it plus the share of the way to the
 *  next; 0 below the first, the last index above the last. */
function position(value: number, sorted: Float32Array) {
  const last = sorted.length - 1
  if (value < sorted[0]) return 0
  if (value > sorted[last]) return last
  let low = 0,
    high = last
  while (low < high) {
    const test = ceilDiv(low + high, 2)
    if (value >= sorted[test]) low = test
    else high = test - 1
  }
  const gap = low < last ? f(sorted[low + 1] - sorted[low]) : 0
  return f(low + (gap > ANGLE_EPSILON ? f(f(value - sorted[low]) / gap) : 0))
}

/** The candela at the fractional grid position (`h`, `v`), both wrapping round the grid. */
function bilinear(p: Photometry, h: number, v: number) {
  const rows = p.hAngles.length,
    columns = p.vAngles.length
  const hi = Math.trunc(h),
    vi = Math.trunc(v)
  const point = (row: number, column: number) =>
    p.candela[(column % columns) + columns * (row % rows)]
  const alongV = (row: number) => lerp(point(row, vi), point(row, vi + 1), f(v - vi))
  return lerp(alongV(hi), alongV(hi + 1), f(h - hi))
}

/** The candela toward horizontal angle `h` and vertical angle `v`, in degrees. */
function candelaToward(p: Photometry, h: number, v: number) {
  if (p.typeA) {
    const vertical = f(v * DEG_TO_RAD),
      horizontal = f(h * DEG_TO_RAD)
    const sinV = f(Math.sin(vertical)),
      x = f(Math.cos(vertical))
    const y = f(sinV * f(Math.sin(horizontal))),
      z = f(sinV * f(Math.cos(horizontal)))
    const turnedV = f(f(Math.asin(clamp(z, -1, 1))) * RAD_TO_DEG)
    const turnedH = -f(f(Math.atan2(y, x)) * RAD_TO_DEG)
    return bilinear(p, position(turnedH, p.hAngles), position(turnedV, p.vAngles))
  }
  // The file's symmetry: its horizontal angles stop at 0 (one plane), 90 (a quadrant), 180 (a half) or 360; an angle past the last
  // folds back into them, mirrored in the odd quadrants. An angle before the first, for a file that starts above 0, is mirrored too.
  const first = p.hAngles[0],
    last = p.hAngles[p.hAngles.length - 1]
  if (last > 0 && h > last) {
    const quadrant = Math.trunc(f(Math.trunc(h) / last))
    h = quadrant === 1 || quadrant === 3 ? f(last - f(h % last)) : f(h % last)
  } else if (first > 0 && h < first) h = f(f(last - first) - h)
  return bilinear(p, position(h, p.hAngles), position(v, p.vAngles))
}

/** The profile's texture: `PROFILE_SIDE` × `PROFILE_SIDE` half-floats, row after row, the candela over the file's greatest. A file
 *  whose greatest is 0 or less gives texels that are not numbers, which the engine's reader turns to 0 as every profile's
 *  (`heldTexel`). */
export function profileTexels(p: Photometry) {
  const step = f(1 / PROFILE_SIDE),
    inverseMax = f(1 / p.maxCandela)
  const texels = new Uint16Array(PROFILE_SIDE * PROFILE_SIDE)
  for (let row = 0; row < PROFILE_SIDE; row++) {
    const h = f(f(row * step) * 360)
    for (let column = 0; column < PROFILE_SIDE; column++) {
      const v = f(f(column * step) * 180)
      texels[row * PROFILE_SIDE + column] = toHalf(f(inverseMax * candelaToward(p, h, v)))
    }
  }
  return texels
}
