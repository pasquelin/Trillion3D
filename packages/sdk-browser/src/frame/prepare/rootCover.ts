// The catalogue's root cover: the pages the session holds whatever the view, beside the streaming
// pool (`../../session/memory/pools.ts`); and its root pages, the root region they ask.
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import { rootCoverage } from '../../geometry/selection/selection.ts'
import {
  hasPage,
  paddedPageBytes,
  pageAddress,
  rootSlotsOf,
  type PageSlotCensus,
} from '../../geometry/rows/page/pageSlots.ts'
import type { WebgpuPageTracking } from '../../geometry/rows/page/pageTracking.ts'
import { createCoverKeys } from '../../geometry/residency/coverKeys.ts'
import { DEFAULT_INITIAL_ROOT_PAGES } from '../../session/engine/common.ts'
import { clampLowWins } from '../../../../math/src/scalar/reals.ts'
import { partitionBy } from '../../../../math/src/select.ts'

/** The pages `roots` hold whatever the view: each root page (`rootPages`), a page a cell holds
 *  (`PageRec.holder`) joining it with its cell. Records without a page take no slot. */
export const coverPagesOf = (roots: readonly ClusterRoot<PageRec>[]) =>
  rootPages(roots).filter((page) => page.holder === undefined && hasPage(page))

/** The bundles of a primitive's `pages` that hold a root — a page no parent replaces, or one of
 *  its ROOT PAGES (`PageRec.pinned`) —: the root cover holds each whole (`rootPages`). */
export function rootBundles(pages: readonly PageRec[]) {
  const bundles = new Set<string>()
  for (const page of pages)
    if ((page.parentError == null || page.pinned) && page.streamUrl !== undefined)
      bundles.add(page.streamUrl)
  return bundles
}

/** What a compiled mesh's ROOT PAGE holds at most — `ROOT_PAGE_BYTES` of pages resident and
 *  `ROOT_PAGE_CLUSTERS` clusters (`compiler/pages/bundles.rs`) —, which it keeps whatever the view
 *  by default (`alwaysResidentKib` 0: one root page): what a run-time cut keeps so too
 *  (`runtimeRootPages`). */
const ROOT_PAGE_BYTES = 32 * 1024,
  ROOT_PAGE_CLUSTERS = 64

/**
 * The ROOT PAGES of `pages`, a primitive cut at run time (`../../geometry/runtime/runtimePrimitive.ts`),
 * each cluster a page of its own in no bundle: as the cook fills a compiled mesh's root page — its
 * roots, then whole groups, coarsest first, while they fit one root page (`ROOT_PAGE_BYTES`,
 * `ROOT_PAGE_CLUSTERS`) —, so a mesh that fits is whole in the image of its join, as a compiled one
 * that fits its root page is, and a larger one keeps its coarsest levels, the finer streamed under
 * the budget. Its roots are held whatever they weigh. A group is the clusters it replaces
 * (`PageRec.group`), at the level of the finest of them; the first group that does not fit ends the
 * walk, so every group held refines clusters held — the coarser groups all came before it.
 */
export function runtimeRootPages(pages: readonly PageRec[]) {
  const held: PageRec[] = []
  const groups = new Map<number, { level: number; pages: PageRec[] }>()
  for (const page of pages) {
    if (!hasPage(page)) continue
    if (page.parentError == null) {
      held.push(page)
      continue
    }
    if (page.group == null) continue
    const group = groups.get(page.group) ?? { level: 0, pages: [] }
    groups.set(page.group, group)
    group.level = Math.max(group.level, page.level ?? 0)
    group.pages.push(page)
  }
  let bytes = 0
  for (const page of held) bytes += paddedPageBytes(page)
  const coarsest = [...groups].sort(([a, g], [b, h]) => h.level - g.level || a - b)
  for (const [, group] of coarsest) {
    let more = 0
    for (const page of group.pages) more += paddedPageBytes(page)
    const clusters = held.length + group.pages.length
    if (bytes + more > ROOT_PAGE_BYTES || clusters > ROOT_PAGE_CLUSTERS) break
    bytes += more
    for (const page of group.pages) held.push(page)
  }
  return held
}

/** The root cover grown to each ROOT PAGE: every page of a primitive's root pages
 *  (`PageRec.pinned`) and of any bundle holding a root — the roots, then the coarsest groups the
 *  cook assigned beside them (`compiler/pages/bundles.rs`) —, or a run-time cut's
 *  (`runtimeRootPages`), so the cut refines it with nothing to load. A compiled root in no bundle
 *  stands alone. Placements sharing their records are walked once. */
function rootPages(roots: readonly ClusterRoot<PageRec>[]) {
  const cover = new Map(rootCoverage(roots, pageAddress).map((page) => [pageAddress(page), page]))
  const walked = new Set<readonly PageRec[]>()
  for (const { pages, runtime } of roots) {
    if (walked.has(pages)) continue
    walked.add(pages)
    if (runtime) {
      for (const page of runtimeRootPages(pages)) cover.set(pageAddress(page), page)
      continue
    }
    const bundles = rootBundles(pages)
    if (bundles.size)
      for (const page of pages)
        if (page.streamUrl !== undefined && bundles.has(page.streamUrl))
          cover.set(pageAddress(page), page)
  }
  return [...cover.values()]
}

/** The root cover, by address and by key: the root pages the session holds; and every ROOT PAGE's
 *  address (`addRootUrls`), the root cover's first. */
export function rootCoverOf(roots: readonly ClusterRoot<PageRec>[], tracking: WebgpuPageTracking) {
  const bootstrap = coverPagesOf(roots)
  const coverUrls = new Set(bootstrap.map(pageAddress))
  const bootstrapKey = createCoverKeys(tracking.keyCount)
  for (const page of bootstrap) bootstrapKey.holders[tracking.keyOf(page)] = 1
  const rootUrls = addRootUrls(roots, new Set(coverUrls))
  return { bootstrap, coverUrls, bootstrapKey, rootUrls }
}

/** The cover `pages` leave it — the open's the bootstrap could not read or load
 *  (`../loop/bootstrap.ts`), a released source's or a refused join's
 *  (`../../placement/append/webgpuRelease.ts`) —: the holder their open or join gave them let go
 *  where they took one (`held`; a join refused before its cover was held took none) — no longer
 *  pinned, kept nor awaited —, and out of the cover's list (`bootstrap`), what the host retains and
 *  the cover is counted by. By address: the list names an address by the record that covered it
 *  first, maybe another source's of the same primitive. */
export function leaveRootCover(
  setup: { bootstrap: PageRec[]; hostRanks: { layOut(): void } },
  sets: { holdCover(pages: readonly PageRec[], held: boolean): void },
  pages: readonly PageRec[],
  held = true,
) {
  if (held) sets.holdCover(pages, false)
  const gone = new Set(pages.map(pageAddress))
  setup.bootstrap.length = partitionBy(
    setup.bootstrap,
    setup.bootstrap.length,
    (page) => !gone.has(pageAddress(page)),
  )
  setup.hostRanks.layOut()
}

/** `into`, the address of each page of `roots` an HLOD cell holds (`PageRec.holder`) added: the
 *  root pages its cell holds while its actor is loaded, which the pool's root region holds beside
 *  the root cover's (`../../geometry/pages/pool/placement.ts`). Placements sharing their records
 *  are walked once. */
export function addRootUrls(roots: readonly ClusterRoot<PageRec>[], into: Set<string>) {
  const walked = new Set<readonly PageRec[]>()
  for (const { pages } of roots) {
    if (walked.has(pages)) continue
    walked.add(pages)
    for (const page of pages)
      if (page.holder !== undefined && hasPage(page)) into.add(pageAddress(page))
  }
  return into
}

/**
 * The ROOT REGION the catalogue asks (`../../geometry/pages/pool/placement.ts`, `RootSlots`): a
 * grain as wide as its widest root page (`bytes`), and as many as every root page it has
 * (`rootUrls`, `most`), the root cover's (`coverUrls`) and every HLOD cell's, which the region
 * grows to as the cells hold theirs (`../io/memory.ts`, `growWebgpuRootRegion`). It opens at
 * `least` within `most`, the root cover's at least.
 */
export function rootRegionOf(
  census: Pick<PageSlotCensus, 'units' | 'unitWidths'>,
  coverUrls: ReadonlySet<string>,
  rootUrls: ReadonlySet<string>,
) {
  const every = rootSlotsOf(census, rootUrls),
    cover = rootSlotsOf(census, coverUrls).slots
  const least = clampLowWins(every.slots, cover, DEFAULT_INITIAL_ROOT_PAGES)
  return { least, most: every.slots, bytes: every.bytes }
}
