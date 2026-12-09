/** `list` cut into rows of four, each its own array: a buffer of `vec4`s as a shader indexes it,
 *  RGBA pixels, a column-major 4×4 matrix's columns. */
export const quadsOf = (list: ArrayLike<number>) =>
  Array.from({ length: list.length / 4 }, (_, i) =>
    Array.from({ length: 4 }, (_, c) => list[i * 4 + c]),
  )
