import { resized } from '../../../../../math/src/sequence/resized.ts'

/**
 * THE RECORDS LISTED FOR THE MEASURE OF THE CLUSTERS' EDGES (`./measure.ts`): queued as pages land, taken by the image that measures
 * them (`take`) and kept at the front of the list till it settles: dropped (`dropped`), its command buffer never ran and they are
 * listed again, ahead of what was queued since; submitted (`submitted`), they were measured and leave the list. One array, no copy.
 */
export function createMeasureList() {
  let listed = new Uint32Array(64),
    count = 0,
    taken = 0
  return {
    /** The first `n` of `records` listed to be measured. */
    queue(records: Uint32Array, n: number) {
      listed = resized(listed, count + n)
      listed.set(records.subarray(0, n), count)
      count += n
    },
    /** The records listed and not taken yet. */
    get pending() {
      return count - taken
    },
    /** The records not taken yet, taken by the image that measures them: a view of them, valid till the next call. */
    take() {
      const from = taken
      taken = count
      return listed.subarray(from, count)
    },
    /** The image that took them submitted: they were measured. */
    submitted() {
      listed.copyWithin(0, taken, count)
      count -= taken
      taken = 0
    },
    /** The image that took them dropped: listed again, ahead of what was queued since. */
    dropped() {
      taken = 0
    },
  }
}
