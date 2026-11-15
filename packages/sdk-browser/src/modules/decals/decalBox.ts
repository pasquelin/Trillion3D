/**
 * A DECAL'S BOX ON THE CPU: the matrix that places the unit cube on it (`decalToWorld`), and what
 * the camera sees of it (`decalScreenExtent`) — none, and the decal costs nothing, where the box
 * lies wholly outside one plane of the view's frustum.
 */

/** The matrix, column-major, that takes the unit cube `[0, 1]³` to the box `min`…`max` of a decal's
 *  own space, placed by `matrix`: `matrix · translate(min) · scale(max − min)`. */
export function decalToWorld(
  out: Float64Array,
  matrix: ArrayLike<number>,
  min: readonly number[],
  max: readonly number[],
) {
  for (let row = 0; row < 4; row++) {
    for (let axis = 0; axis < 3; axis++)
      out[axis * 4 + row] = matrix[axis * 4 + row] * (max[axis] - min[axis])
    out[12 + row] =
      matrix[row] * min[0] + matrix[4 + row] * min[1] + matrix[8 + row] * min[2] + matrix[12 + row]
  }
  return out
}

/** The world position of a corner, written by `decalScreenExtent`. */
const corner = new Float64Array(4)

/**
 * The extent in pixels — the larger side of its bounds on the screen — of the box the unit cube
 * makes under `toWorld`, seen through `viewProj` on a `width × height` image: 0 where every corner
 * lies past one plane of the frustum (left, right, top, bottom, or behind the eye), the image's
 * larger side where a corner lies behind the eye (the box holds it or crosses its plane).
 */
export function decalScreenExtent(
  viewProj: ArrayLike<number>,
  toWorld: ArrayLike<number>,
  width: number,
  height: number,
) {
  let outside = 0b11111,
    behind = false
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity
  for (let at = 0; at < 8; at++) {
    for (let row = 0; row < 4; row++)
      corner[row] =
        toWorld[row] * (at & 1) +
        toWorld[4 + row] * ((at >> 1) & 1) +
        toWorld[8 + row] * ((at >> 2) & 1) +
        toWorld[12 + row]
    const [a, b, c, d] = corner
    const x = viewProj[0] * a + viewProj[4] * b + viewProj[8] * c + viewProj[12] * d
    const y = viewProj[1] * a + viewProj[5] * b + viewProj[9] * c + viewProj[13] * d
    const h = viewProj[3] * a + viewProj[7] * b + viewProj[11] * c + viewProj[15] * d
    outside &=
      (x > h ? 1 : 0) | (x < -h ? 2 : 0) | (y > h ? 4 : 0) | (y < -h ? 8 : 0) | (h <= 0 ? 16 : 0)
    if (h <= 0) behind = true
    else {
      minX = Math.min(minX, x / h)
      maxX = Math.max(maxX, x / h)
      minY = Math.min(minY, y / h)
      maxY = Math.max(maxY, y / h)
    }
  }
  if (outside) return 0
  if (behind) return Math.max(width, height)
  const span = (from: number, to: number, size: number) =>
    ((Math.min(to, 1) - Math.max(from, -1)) / 2) * size
  return Math.max(span(minX, maxX, width), span(minY, maxY, height), 1)
}
