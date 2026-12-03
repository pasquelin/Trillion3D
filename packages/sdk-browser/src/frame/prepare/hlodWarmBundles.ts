/**
 * WHAT A WARM-UP ASKS OF A PAGE LIST'S GEOMETRY: the pages of its first `PREFETCH_BUNDLES` bundles
 * past what is resident from the start, the coarsest first — a warming actor's past its root page
 * (`hlodWarm.ts`), a held cell file's placement's past its root cover (`heldWarm.ts`).
 */

/** The bundles past what is resident from the start whose pages a warm-up asks: the first, the
 *  coarsest. */
export const PREFETCH_BUNDLES = 16

/** The ranks of `ranks` — listed coarsest first, those resident from the start left out — that lie
 *  in their first `PREFETCH_BUNDLES` bundles, `bundleOf` naming each one's, and how many bundles
 *  they lie in. */
export function firstBundles<B>(ranks: readonly number[], bundleOf: (rank: number) => B) {
  const bundles = new Set<B>(),
    kept: number[] = []
  for (const rank of ranks) {
    const bundle = bundleOf(rank)
    if (!bundles.has(bundle)) {
      if (bundles.size === PREFETCH_BUNDLES) continue
      bundles.add(bundle)
    }
    kept.push(rank)
  }
  return { ranks: kept, bundles: bundles.size }
}
