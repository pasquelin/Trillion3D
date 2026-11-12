import { heapInts, type Ints } from '../../../wasm/arenaInts.ts'

/** Copies `source` into `target` from its rank `at`, rank by rank: neither push, nor a prior clear;
 *  `target` is cut to what it holds then, the list itself kept — a list held from one image to the
 *  next is never made in one. A typed buffer of packed ranks is grown and never shrunk, so `count`
 *  names its live ranks when it is shorter (`#1235`). */
export function copyRanks<T>(target: T[], source: ArrayLike<T>, count = source.length, at = 0) {
  for (let i = 0; i < count; i++) target[at + i] = source[i]
  target.length = at + count
}

/** The packed ranks of a record list, parallel to it: `count` names the live ranks of `ids`, the
 *  room of `ints`. A copy's `ints` is its own, grown and never shrunk; a difference's
 *  (`createCutDelta`'s `ranks`) names the difference's held list, another at each difference:
 *  read in the image, never kept or written. In the arena, `ints.offset` is what the retained
 *  ranks' kernel reads it by (`../../streaming/hostRanks.ts`). */
export type RankList = { readonly ids: Int32Array; count: number; ints: Ints }

/** A list of packed ranks, held in `ints`: on the heap unless said. */
export const createRankList = (ints: Ints = heapInts()): RankList => ({
  ints,
  count: 0,
  get ids() {
    return this.ints.view
  },
})

/** Copies the first `count` ranks of `source` into `target` in one block move. */
export function copyRankList(target: RankList, source: Int32Array, count: number) {
  target.ints.fit(count)
  target.ids.set(count === source.length ? source : source.subarray(0, count))
  target.count = count
}
