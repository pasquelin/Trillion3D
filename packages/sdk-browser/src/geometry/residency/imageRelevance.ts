import type { PageRec } from '../selection/types.ts'
import type { WebgpuPageTracking } from '../rows/page/pageTracking.ts'
import type { CoverKeys } from './coverKeys.ts'

/**
 * Whether bytes arriving for these clusters can change the image. The answer reads only the sets
 * the residency path already carries: the bootstrap cover, what the image keeps (the upload queue
 * and what it draws), what the cache holds pinned and what the cut asks for past the page budget. A
 * cluster in none of them is neither drawn, nor queued, nor waited for: its arrival leaves the held
 * frame alone. When in doubt, yes.
 */
export function createImageRelevance(options: {
  tracking: WebgpuPageTracking
  /** The root cover's holders per key, read through their owner at each use (`./coverKeys.ts`). */
  bootstrapKey: CoverKeys
  requests: (key: number) => boolean
  /** Whether the cache holds the page of `key` pinned. */
  pinned: (key: number) => boolean
}) {
  const { tracking, bootstrapKey, requests, pinned } = options
  const { keep } = tracking
  return (recs: readonly PageRec[]) => {
    for (let i = 0; i < recs.length; i++) {
      const key = tracking.keyOf(recs[i])
      if (bootstrapKey.holders[key] || keep.has(key) || pinned(key) || requests(key)) return true
    }
    return false
  }
}
