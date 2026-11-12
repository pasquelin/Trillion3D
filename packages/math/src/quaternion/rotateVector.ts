/**
 * A vector held in an array turned by a unit quaternion, read where it is turned: a number handed
 * to a call V8 does not inline is boxed, a heap allocation each call, so a frame's path turns the
 * vectors it holds through here. `rotateByQuaternion` turns its numbers with it.
 */

/** The vector at `at` of `v` turned by the unit quaternion `q` into `out`: `v + w·t + q × t`, `t`
 *  being `2 q × v`. Its three are read before the first write, so `out` may be `v`. */
export function rotateVectorByQuaternion(
  out: Float64Array,
  q: ArrayLike<number>,
  v: ArrayLike<number>,
  at = 0,
) {
  const x = v[at],
    y = v[at + 1],
    z = v[at + 2]
  const tx = 2 * (q[1] * z - q[2] * y),
    ty = 2 * (q[2] * x - q[0] * z),
    tz = 2 * (q[0] * y - q[1] * x)
  out[0] = x + q[3] * tx + q[1] * tz - q[2] * ty
  out[1] = y + q[3] * ty + q[2] * tx - q[0] * tz
  out[2] = z + q[3] * tz + q[0] * ty - q[1] * tx
  return out
}
