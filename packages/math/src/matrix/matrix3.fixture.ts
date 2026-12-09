// The 3×3 matrices the tests read.

/** The point `(u, v)` through the column-major 2D affine `m`. */
export const affinePoint = (m: ArrayLike<number>, u: number, v: number) => [
  m[0] * u + m[3] * v + m[6],
  m[1] * u + m[4] * v + m[7],
]
