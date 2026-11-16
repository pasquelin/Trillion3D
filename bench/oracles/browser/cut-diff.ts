// Oracles of the "cut by delta" batch: the previous code, copied as-is. The cut
// readers rewalked the list published by the sample every frame; the bench compares them
// to those that now read only a delta. The copies are wanted duplicates: that is the oracle.
import type { PageRec } from '../../../packages/sdk-browser/src/geometry/selection/types.ts'
import type { RequestStamps } from '../../../packages/sdk-browser/src/geometry/selection/requests.ts'

/** `packages/sdk-browser/src/frame/loop/hold.ts:cutComplete` before the batch: the whole cut reread for a single verdict. */
export function referenceCutComplete(desired: readonly PageRec[]) {
  for (let i = 0; i < desired.length; i++) if (!desired[i].array) return false
  return true
}

/** `packages/sdk-browser/src/frame/io/hostLists.ts:pendingUrls` before the batch: `collectPendingUrls` on the whole cut. */
export function referencePendingUrls(
  desired: readonly PageRec[],
  stamps: RequestStamps,
  into: string[],
) {
  stamps.begin()
  into.length = stamps.mark(desired, into, 0, true)
  return into
}
