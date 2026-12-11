// The f32 dot and cross products of three components, every product and sum rounded
// (`Math.fround`) in the shader's order: the one model the CPU oracles of the shaders replay.

type Vec3 = ArrayLike<number>

/** The cross product of `a` and `b`, written into `out` (each component already f32: a
 *  `Float32Array` keeps it exactly). */
export function crossInto<T extends { [k: number]: number }>(out: T, a: Vec3, b: Vec3): T {
  out[0] = Math.fround(Math.fround(a[1] * b[2]) - Math.fround(a[2] * b[1]))
  out[1] = Math.fround(Math.fround(a[2] * b[0]) - Math.fround(a[0] * b[2]))
  out[2] = Math.fround(Math.fround(a[0] * b[1]) - Math.fround(a[1] * b[0]))
  return out
}

/** The cross product of `a` and `b`. */
export const cross = (a: Vec3, b: Vec3) => crossInto<[number, number, number]>([0, 0, 0], a, b)

/** The dot product of `a` and `b`. */
export const dot = (a: Vec3, b: Vec3): number =>
  Math.fround(
    Math.fround(Math.fround(a[0] * b[0]) + Math.fround(a[1] * b[1])) + Math.fround(a[2] * b[2]),
  )
