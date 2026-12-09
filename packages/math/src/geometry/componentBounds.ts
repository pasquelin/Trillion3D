/** The least and greatest of each of `width` components over the interleaved vectors `values`
 *  (a glTF accessor's `min` and `max`): the first vector, then each later one where it passes
 *  them, so a NaN after the first never takes a bound, and `[]` both for no vectors. */
export function componentBounds(values: ArrayLike<number>, width: number) {
  const min = Array.from({ length: Math.min(width, values.length) }, (_, c) => values[c]),
    max = [...min]
  for (let at = width; at < values.length; at += width)
    for (let c = 0; c < width; c++) {
      const v = values[at + c]
      if (v < min[c]) min[c] = v
      if (v > max[c]) max[c] = v
    }
  return { min, max }
}
