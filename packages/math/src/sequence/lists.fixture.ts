/** `list` cut into rows of four, each its own array: a buffer of `vec4`s as a shader indexes it,
 *  RGBA pixels, a column-major 4×4 matrix's columns. */
export const quadsOf = (list: ArrayLike<number>) =>
  Array.from({ length: list.length / 4 }, (_, i) =>
    Array.from({ length: 4 }, (_, c) => list[i * 4 + c]),
  )

/** `f` on each item of `items`, one after the other: each awaited before the next starts (one GPU
 *  world at a time), its results in the items' order. */
export async function inTurn<T, R>(items: readonly T[], f: (item: T) => Promise<R>) {
  const results: R[] = []
  for (const item of items) results.push(await f(item))
  return results
}
