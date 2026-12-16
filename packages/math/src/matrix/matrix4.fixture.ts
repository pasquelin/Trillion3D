// The matrices the tests build.

/** The column-major translation by `(x, y, z)`, as a list. */
export const translationList = (x = 0, y = 0, z = 0) => [
  1,
  0,
  0,
  0,
  0,
  1,
  0,
  0,
  0,
  0,
  1,
  0,
  x,
  y,
  z,
  1,
]

/** `translationList` in a `Float64Array`. */
export const translation = (x = 0, y = 0, z = 0) => Float64Array.from(translationList(x, y, z))

/** The column-major pose turned by `angle` radians about +y, scaled by `scale`, then moved to `t`,
 *  as a list. */
export const yawPose = (angle: number, t: readonly number[], scale = 1) => {
  const c = Math.cos(angle) * scale,
    s = Math.sin(angle) * scale
  return [c, 0, -s, 0, 0, scale, 0, 0, s, 0, c, 0, t[0], t[1], t[2], 1]
}
