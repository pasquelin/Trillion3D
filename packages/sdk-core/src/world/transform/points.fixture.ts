// The transform tests' point arithmetic: a point taken through a column-major 4x4.
import { transformProjectivePoint } from '../../../../math/src/vector/vector.ts'
/** A column-major 4x4 applied to the point `(x, y, z, 1)`, divided by w. */
export const transformPoint = (m: ArrayLike<number>, [x, y, z]: number[]) =>
  transformProjectivePoint([0, 0, 0], m, x, y, z)
