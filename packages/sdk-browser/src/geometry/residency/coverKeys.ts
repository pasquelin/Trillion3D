import { resized } from '../../../../math/src/sequence/resized.ts'

/**
 * The holders of each page key of the root cover, one byte a key (`coverHolders.ts`): `holders`,
 * as many as the catalogue holds keys. A source added to the session brings keys and a compaction
 * of the catalogue gives some back (`fitCoverKeys`): the table is then replaced, its room grown by
 * the engine's one rule (`resized`), so it takes the bytes of the keys the catalogue held at most,
 * never the id space. Every reader reads `holders` through this owner at each use and never keeps
 * the array: a key a growth brought reads and counts at once, the keys it held untouched.
 */
export interface CoverKeys {
  holders: Uint8Array
}

/** The cover's table over `count` keys, held by none. */
export const createCoverKeys = (count: number): CoverKeys => ({ holders: new Uint8Array(count) })

/** `keys` holds `count` keys: the new ones held by none, those past `count` — given back by a
 *  compaction of the catalogue, held by none (`../../placement/ranks/compactKeys.ts`) — dropped,
 *  zeroed in the table's room so that a later growth over them finds them held by none. */
export function fitCoverKeys(keys: CoverKeys, count: number) {
  const { holders } = keys
  if (count === holders.length) return
  holders.fill(0, count)
  keys.holders = resized(new Uint8Array(holders.buffer), count).subarray(0, count)
}
