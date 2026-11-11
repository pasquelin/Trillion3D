import type { createHostRankDelta } from './hostRanks.ts'
import type { Ranked } from './rankClosures.ts'

/** `records`' bundles read from now on through a getter that counts each read: a moved frame closes
 *  a tabled rank over integers, and reads none (#1569). */
export function countBundleReads(records: readonly Ranked[]) {
  const reads = { count: 0 }
  for (const rec of records) {
    const dependencies = rec.dependencies
    Object.defineProperty(rec, 'dependencies', {
      get: () => (reads.count++, dependencies),
      configurable: true,
    })
  }
  return reads
}

/** A pass of `delta` that keeps `cut` and the bundles it is installed after, as a moved frame's. */
export function closedPass(delta: ReturnType<typeof createHostRankDelta>, cut: readonly Ranked[]) {
  delta.begin()
  delta.markClosed(cut)
  return delta.finish()
}
