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
