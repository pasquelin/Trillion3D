/**
 * THE CATALOGUE TAKES THE PAGES OF A SOURCE ADDED TO THE SESSION (`addPlacements`). The tables the
 * open made once for the pages it held — the request ranks and their stamps, the host's rank delta,
 * the residency keys, the pages by request, the slot widths and the root cover —
 * take the new records behind the ones they hold, by the rule the open numbered them with: an
 * address or a request key the session knows keeps its rank, a new one takes the next. Nothing is
 * walked but the records added.
 *
 * What the pool must hold for them is drawn again from the catalogue (`growWebgpuPagePool`): the
 * homes of the new streaming pages behind the others, a slot widened where a page asks it. The draw
 * batches grow to the widest page the catalogue holds, as the open sizes them for its own
 * (`setup.maxCorners`): a session opened on less — on nothing, a world whose model joins later —
 * takes a page of every cluster the format holds, its bins made again for it
 * (`../render/visibleTables.ts`).
 */
import type { PageRec, ClusterRoot } from '../../geometry/selection/types.ts'
import { surfaceOf } from '../../geometry/pages/surface.ts'

/** What a record let go for good wears: the surface of no material, one record never written. */
const NO_SURFACE = surfaceOf([])
import {
  indexPageRequests,
  indexPagesByUrl,
  pageRequestUrl,
} from '../../geometry/selection/requests.ts'
import {
  describePageSlots,
  pageAddress,
  pageCorners,
  paddedPageBytes,
  pageUnit,
} from '../../geometry/rows/page/pageSlots.ts'
import { indexSourceBytes, takeHeldBytes } from '../io/catalogue.ts'
import { growCoverKeys } from '../../geometry/residency/coverKeys.ts'
import type { GrownPages } from '../../geometry/pages/pool/resize.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { addRootUrls, coverPagesOf, rootRegionOf } from './rootCover.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { VIS_TRIANGLE_MASK } from '../../visibility/visWords.ts'

/** What a collection of a source brings the catalogue (`createCollector`). */
export type Brought = { allPages: PageRec[]; roots: ClusterRoot<PageRec>[] }

/** The corners of the widest page a draw names every triangle of: the triangles a visibility
 *  identifier addresses (`VIS_TRIANGLE_BITS`), three each. */
const ADDRESSED_CORNERS = 3 * (VIS_TRIANGLE_MASK + 1)

/** Why the catalogue cannot take `pages` where it stands, said by name — a page too wide named,
 *  with its corners —; none when it can. A page wider than the draw batches is taken, the batches
 *  grown to it (`growCatalogue`). */
export function catalogueRefusal(rt: WebgpuPagesRuntime, pages: readonly PageRec[]) {
  const { census } = rt.setup
  for (const page of pages) {
    const address = pageAddress(page),
      corners = pageCorners(page)
    if (corners > ADDRESSED_CORNERS)
      return `a page wider than a visibility identifier addresses (${address}: ${corners} corners, ${ADDRESSED_CORNERS} at most)`
    const home = census.homes.get(address)
    if (home === undefined) continue
    if (census.geometryUrls.get(address) !== page.geometryPage?.url)
      return 'an address of two pages'
    if (paddedPageBytes(page) > home) return 'a page wider than its home'
  }
  return undefined
}

/**
 * The catalogue holds `brought` from now on (`catalogueRefusal` said it can): its records ranked
 * by request and by key, listed by request, described for the pool. Returns what the pool must be
 * drawn for, and the cover its roots add, which the session holds once the pool has it
 * (`holdCatalogueCover`).
 */
export function growCatalogue(rt: WebgpuPagesRuntime, brought: Brought) {
  const { setup } = rt,
    { allPages, roots } = brought
  // The request ranks, and every table indexed by rank.
  const urls = setup.requestUrls
  indexPageRequests(allPages, setup.requests)
  for (const page of allPages)
    if (page.requestIndex === urls.length) urls.push(pageRequestUrl(page))
  setup.requestStamps.grow(urls.length)
  // The residency keys, and the table of the cover over them.
  const { tracking } = setup
  tracking.append(allPages)
  growCoverKeys(setup.bootstrapKey, tracking.keyCount)
  indexPagesByUrl(allPages, setup.byUrl)
  takeHeldBytes(allPages, setup.sourceBytes)
  indexSourceBytes(allPages, setup.sourceBytes)
  for (const page of allPages) setup.allPages.push(page)
  // The surfaces they wear counted by the census from now on: the classes they draw under are the
  // session's, never let go while a record wears them (`ShadeCensus.count`).
  rt.vis.shadeCensus?.count(allPages, 1)
  // What the pool lays out: the streaming pages the records add, and their widths.
  const { census } = setup
  const fresh = new Set<string>()
  for (const page of allPages) {
    const { unit } = pageUnit(page)
    if (!census.unitWidths.has(unit)) fresh.add(unit)
  }
  describePageSlots(allPages, census)
  // The draw batches hold the widest page from now on: the bins are made again for it.
  setup.maxCorners = Math.max(setup.maxCorners, census.maxCorners)
  const widths = new Map<string, number>()
  let added = 0
  for (const unit of fresh) {
    // A record that is no page — a world record no mesh wears — has no home: it takes no slot.
    const width = census.unitWidths.get(unit)
    if (width === undefined) continue
    widths.set(unit, width)
    added += width
  }
  setup.pageBytes = Math.max(setup.pageBytes, census.pageBytes)
  const cover = growCover(setup, roots)
  // The retained ranks' tables, by rank and by page: the cover's rows its new pages included.
  setup.hostRanks.grow(urls.length, allPages)
  // The root region the catalogue now asks: never fewer grains than it holds.
  const asked = rootRegionOf(census, setup.coverUrls, setup.rootUrls)
  const region = Object.assign(setup.rootRegion, asked)
  Object.assign(setup.geometryShape, {
    pageBytes: setup.pageBytes,
    uniquePages: census.unitWidths.size,
    homeBytes: (setup.geometryShape.homeBytes ?? 0) + added,
    rootPages: Math.max(setup.geometryShape.rootPages, region.least),
    rootBytes: region.bytes,
  })
  return { grown: { pageBytes: setup.pageBytes, widths } satisfies GrownPages, cover }
}

/** `pages`, which the catalogue took (`growCatalogue`), leave the session for good
 *  (`PageRec.left`) — their join refused once it took them, or their source or generation let go
 *  (`../../placement/append/classMoveParked.ts`) —: the census counts out the surfaces they wore
 *  (`ShadeCensus.count`), once each, so that the classes they drew under can be let go, and each
 *  wears the surface of no material from then on (`surfaceOf([])`) and names no source, letting go
 *  of its own and of the source it was drawn from — a world's batch, its entry, its material's copy
 *  and its graph —, which the world dropped with the entry no batch wears. Their ranks stay until
 *  the next cut made beside packs the roots without theirs
 *  (`../../placement/ranks/compactSession.ts`). */
export function leaveCatalogue(rt: WebgpuPagesRuntime, pages: Iterable<PageRec>) {
  const left: PageRec[] = []
  for (const rec of pages) {
    if (rec.left) continue
    rec.left = true
    left.push(rec)
  }
  if (!left.length) return
  rt.vis.shadeCensus?.count(left, -1)
  for (const rec of left) {
    rec.material = NO_SURFACE
    rec.drawSource = undefined
  }
}

/** The cover the roots added hold whatever the view, listed by the catalogue: the pool holds it
 *  beside its streaming slots. Their root pages join the catalogue's (`addRootUrls`). */
function growCover(setup: WebgpuPagesRuntime['setup'], roots: readonly ClusterRoot<PageRec>[]) {
  const covered = coverPagesOf(roots).filter((page) => !setup.coverUrls.has(pageAddress(page)))
  for (const page of covered) {
    setup.coverUrls.add(pageAddress(page))
    setup.rootUrls.add(pageAddress(page))
    setup.bootstrap.push(page)
  }
  addRootUrls(roots, setup.rootUrls)
  return covered
}

/** The session holds `cover`, loaded before any other page as the open's cover is. */
export function holdCatalogueCover(rt: WebgpuPagesRuntime, cover: readonly PageRec[]) {
  if (!cover.length) return
  rt.services.residencySets.holdCover(cover, true)
  rt.run.gate.resourcesChanged(CAUSE.catalogueCover)
}

/** `cover` loaded into the pool now, each page pinned on arrival, as the open's is before its first
 *  image (`../loop/bootstrap.ts`, `pinCover`): the image the roots join draws it. A page the pool
 *  refuses is left to the streaming, which asks it as any page of the cover. */
export async function loadCatalogueCover(rt: WebgpuPagesRuntime, cover: readonly PageRec[]) {
  const cache = rt.gpu.cache
  if (!cache) return
  const load = (page: PageRec) => cache.load(pageAddress(page), rt.signal, true).catch(() => {})
  await Promise.all(cover.map(load))
}
