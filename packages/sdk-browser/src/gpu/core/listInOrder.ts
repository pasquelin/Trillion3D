/**
 * Puts the `count` pairs of words a kernel listed in `words`, from the word `from` on, in the order of their values (#1573). A kernel lists by
 * an atomic, in the order the device runs its threads, and what is read off such a list — the pages of the surface atlas, the bricks
 * of the meshes' fields — takes its place in an atlas by that order: a reference, drawn twice, must find one order.
 */
export function pairsInOrder(words: Uint32Array, from: number, count: number) {
  const pairs = words.slice(from, from + count * 2)
  new BigUint64Array(pairs.buffer).sort()
  words.set(pairs, from)
}
