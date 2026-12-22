import type { PageRec } from './types.ts'
import { hasPage } from '../rows/page/pageSlots.ts'

/** A streaming bundle as its records are linked: the bundles it is installed after, in the order
 *  its cook lists them. */
type Listed = { readonly dependencies: readonly number[] }

/** What a bundle installed after none lists. */
const NONE: readonly PageRec[] = []

/** One record of each bundle `listed` names, in its order, from `fetched` — each bundle's first
 *  record with a page —; `BUNDLE_DEPENDENCY_UNRECORDED` for a bundle none lies in. `bundle` is the
 *  bundle that lists them. */
function recordsOf(listed: readonly number[], fetched: readonly PageRec[], bundle: number) {
  if (!listed.length) return NONE
  return listed.map((dependency) => {
    const rec = fetched[dependency]
    if (!rec)
      throw new Error(`BUNDLE_DEPENDENCY_UNRECORDED: bundle ${bundle} lists bundle ${dependency}`)
    return rec
  })
}

/**
 * The compiled install order of a DAG's records, read once per placement — a primitive's
 * (`streams.pages`) or the world DAG's (`world-roots.table`, `../hlod/worldRecords.ts`) —: each
 * record with a page receives, as `dependencies`, one record of every streaming bundle its own
 * bundle lists (`docs/FORMAT.md`), in the cook's order. A page names the clusters it takes vertices
 * of by the place of their bundle in that list (`../pages/pool/namedRanks.ts`): a listed bundle
 * no record with a page lies in is refused by name, `BUNDLE_DEPENDENCY_UNRECORDED`, where leaving
 * it out would move every bundle after it up one place, and its vertices be read in another page.
 * A bundle's clusters receive their bytes together, so one record of it says whether the bundle is
 * there and under which request it is fetched — a geometry page as a slice of it
 * (`../streaming/pageStreamer.ts`). The list is shared by every record of the bundle, and a bundle
 * that depends on nothing — a root page — shares an empty one.
 *
 * `bundles` are the DAG's streaming bundles, and `bundleOf` names the one `recs[index]` lies in,
 * none for a record no bundle holds. A record without a page (`hasPage`) stands for no bundle and
 * receives no list: it is never read.
 */
export function linkBundleDependencies(
  bundles: readonly Listed[] | undefined,
  recs: readonly PageRec[],
  bundleOf: (index: number) => number | undefined,
) {
  if (!bundles?.length) return
  const bundleAt = (index: number) => (hasPage(recs[index]) ? bundleOf(index) : undefined)
  const fetched: PageRec[] = []
  recs.forEach((rec, index) => {
    const bundle = bundleAt(index)
    if (bundle !== undefined) fetched[bundle] ??= rec
  })
  // Made for the bundles a record with a page lies in alone: no other is read.
  const lists: (readonly PageRec[])[] = []
  recs.forEach((rec, index) => {
    const bundle = bundleAt(index)
    if (bundle !== undefined)
      rec.dependencies = lists[bundle] ??= recordsOf(bundles[bundle].dependencies, fetched, bundle)
  })
}
