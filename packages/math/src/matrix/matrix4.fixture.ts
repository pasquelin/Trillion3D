// The matrices the 4×4 tests build.

/** The column-major translation by `(x, y, z)`. */
export const translation = (x: number, y: number, z: number) =>
  Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1])
