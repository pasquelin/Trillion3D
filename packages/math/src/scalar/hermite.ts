/**
 * One coordinate of the smooth curve between two of its points: `b` at `w = 0`, `c` at `w = 1`,
 * leaving `b` with the slope `u = (c − a) / 2` and reaching `c` with `v = (d − b) / 2`, `a` the
 * point before `b` and `d` the one after `c`. `w2` is `w·w` and `w3` is `w2·w`, computed once by
 * the caller for its three axes.
 *
 * `P(w) = b + u·w + q·w² + k·w³` starts at `b` with slope `u`; its end at `w = 1` fixes the rest:
 *     P(1) = b + u + q + k = c,   P'(1) = u + 2q + 3k = v
 *     →  k = 2b − 2c + u + v,   q = 3c − 3b − 2u − v
 *
 * Every operation rounds once, in the order written, and that order is part of the result: each
 * end is scaled before the subtraction (`3c − 3b` rounds otherwise than `3(c − b)`), and the powers
 * are summed from the highest down, not by Horner's rule, the point `b`, usually the largest term,
 * last. `splineSpan.test.ts` pins it bit for bit.
 */
export function splineSpan(
  a: number,
  b: number,
  c: number,
  d: number,
  w: number,
  w2: number,
  w3: number,
) {
  const u = (c - a) * 0.5,
    v = (d - b) * 0.5,
    k = 2 * b - 2 * c + u + v,
    q = 3 * c - 3 * b - 2 * u - v
  return k * w3 + q * w2 + u * w + b
}

/**
 * The cubic Hermite basis at `w` in `[0, 1]`, into `out[0..4]`, by `w² = w·w` and `w³ = w²·w`: the
 * weights of the start value `2w³ − 3w² + 1`, of the start tangent `w³ − 2w² + w`, of the end
 * value `−2w³ + 3w²` and of the end tangent `w³ − w²`. The twin of the Rust crate's
 * `hermite_basis`; it rounds otherwise than `splineSpan`, so the two forms keep apart.
 */
export function hermiteBasis(out: Float64Array, w: number) {
  const w2 = w * w,
    w3 = w2 * w
  out[0] = 2 * w3 - 3 * w2 + 1
  out[1] = w3 - 2 * w2 + w
  out[2] = -2 * w3 + 3 * w2
  out[3] = w3 - w2
  return out
}

/**
 * The slopes of the cubic Hermite basis at `w` in `[0, 1]`, into `out[0..4]`: `hermiteBasis`'s
 * weights differentiated by `w` — of the start value `6w² − 6w`, of the start tangent
 * `3w² − 4w + 1`, of the end value `6w − 6w²` and of the end tangent `3w² − 2w`. Over a segment of
 * `span` seconds, the curve's slope per second is the values weighted and divided by `span`, plus
 * the tangents weighted as they are (glTF's `CUBICSPLINE` tangents, per second already).
 */
export function hermiteSlopeBasis(out: Float64Array, w: number) {
  const w2 = w * w
  out[0] = 6 * w2 - 6 * w
  out[1] = 3 * w2 - 4 * w + 1
  out[2] = 6 * w - 6 * w2
  out[3] = 3 * w2 - 2 * w
  return out
}
