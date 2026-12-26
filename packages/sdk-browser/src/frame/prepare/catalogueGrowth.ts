/**
 * THE CATALOGUE TAKES THE PAGES OF A SOURCE ADDED TO THE SESSION (`addPlacements`). The tables the
 * open made once for the pages it held — the request ranks and their stamps, the host's rank delta,
 * the residency keys, the pages by request, the slot widths and the root cover —
 * take the new records behind the ones they hold, by the rule the open numbered them with: an
 * address or a request key the session knows keeps its rank, a new one takes the first a compaction
 * gave back (`../../placement/ranks/compactKeys.ts`), else the next. Nothing is walked but the
 * records added.
 *
 * What the pool must hold for them is drawn again from the catalogue (`growWebgpuPagePool`): the
 * homes of the new streaming pages behind the others, a slot widened where a page asks it. The draw
 * batches grow to the widest page the catalogue holds, as the open sizes them for its own
 * (`../render/visibleTables.ts` `drawCorners`): a session opened on less — on nothing, a world whose model joins later —
 * takes a page of every cluster the format holds, its bins made again for it
 * (`../render/visibleTables.ts`).
 */
import { clampLowWins } from '../../../../math/src/scalar/reals.ts'
import type { PageRec, ClusterRoot } from '../../geometry/selection/types.ts'
import { surfaceOf } from '../../geometry/pages/surface.ts'

/** What a record let go for good wears: the surface of no material, one record never written. */
const NO_SURFACE = surfaceOf([])
/** And what it reads of its source's vertices: none (`PageRec.attributes`). */
const NO_ATTRIBUTES: PageRec['attributes'] = Object.freeze({})
import { indexPagesByUrl, rankPageRequests } from '../../geometry/selection/requests.ts'
import {
  describePageSlots,
  forgetPageSlots,
  pageAddress,
  paddedPageBytes,
  pageUnit,
  unaddressedPage,
} from '../../geometry/rows/page/pageSlots.ts'
import { indexSourceBytes, takeHeldBytes } from '../io/catalogue.ts'
import { fitCoverKeys } from '../../geometry/residency/coverKeys.ts'
import type { GrownPages } from '../../geometry/pages/pool/resize.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { addRootUrls, coverPagesOf } from './rootCover.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

/** What a collection of a source brings the catalogue (`createCollector`). */
export type Brought = { allPages: PageRec[]; roots: ClusterRoot<PageRec>[] }

/** Why the catalogue cannot take `pages` where it stands, said by name — a page past what a
 *  visibility identifier addresses named, with its corners (`unaddressedPage`) —; none when it can. A page wider than the draw batches is taken, the batches
 *  grown to it (`growCatalogue`). */
export function catalogueRefusal(rt: WebgpuPagesRuntime, pages: readonly PageRec[]) {
  const { census } = rt.setup
  for (const page of pages) {
    const unaddressed = unaddressedPage(page)
    if (unaddressed) return unaddressed
    const address = pageAddress(page)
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
  rankPageRequests(allPages, setup.requests, urls, setup.requestsGiven)
  setup.requestStamps.grow(urls.length)
  // The residency keys, and the table of the cover over them.
  const { tracking } = setup
  tracking.append(allPages)
  fitCoverKeys(setup.bootstrapKey, tracking.keyCount)
  indexPagesByUrl(allPages, setup.byUrl)
  takeHeldBytes(allPages, setup.sourceBytes)
  indexSourceBytes(allPages, setup.sourceBytes)
  for (const page of allPages) setup.allPages.push(page)
  // The surfaces they wear counted by the census from now on: the classes they draw under are the
  // session's, never let go while a record wears them (`ShadeCensus.count`).
  rt.vis.shadeCensus?.count(allPages, 1)
  // What the pool lays out: the streaming pages of the records it holds no home of, and their
  // widths. Asked of the pool, not of the census: a page another join brought may have no home yet,
  // and never one, that join's growth of the pool failing.
  const { census } = setup,
    { cache } = rt.gpu
  const fresh = new Set<string>()
  for (const page of allPages) {
    const { unit } = pageUnit(page)
    if (!(cache ? cache.housed(unit) : census.unitWidths.has(unit))) fresh.add(unit)
  }
  // The draw batches hold the widest page from now on (`drawCorners`): the bins made again for it.
  describePageSlots(allPages, census)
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
  const cover = growCover(rt, roots)
  // The retained ranks' tables, by rank and by page: the cover's rows its new pages included.
  setup.hostRanks.grow(urls.length, allPages)
  followShape(rt, widths, added)
  return { grown: { pageBytes: setup.pageBytes, widths } satisfies GrownPages, cover }
}

/** No streaming page joining. */
const NO_WIDTHS: ReadonlyMap<string, number> = new Map()

/**
 * The catalogue's shape the pool's rule reads (`setup.geometryShape`), followed: the widest streaming
 * page, how many streaming pages there are, the bytes their homes span with those `widths` names
 * joined — the pool's own count, the streaming pages let go freed first (`joinedHomeBytes`), else
 * `added` more — and the root region the catalogue asks (`rootTally`): never fewer grains than it
 * holds while its root pages need them, never more than those it has, the least it opens at at
 * least, each grain the widest root page's.
 */
function followShape(rt: WebgpuPagesRuntime, widths: ReadonlyMap<string, number>, added = 0) {
  const { setup } = rt,
    shape = setup.geometryShape,
    cache = rt.gpu.cache
  const asked = setup.rootTally.region()
  const region = Object.assign(setup.rootRegion, asked)
  Object.assign(shape, {
    pageBytes: setup.pageBytes,
    uniquePages: setup.census.unitWidths.size,
    homeBytes: cache ? cache.joinedHomeBytes(widths) : (shape.homeBytes ?? 0) + added,
    rootPages: clampLowWins(shape.rootPages, region.least, region.most),
    rootBytes: region.bytes,
  })
}

/**
 * The streaming pages of `records`, which the session let go for good with their source
 * (`../../placement/append/webgpuRelease.ts`, `letPagesGo`) — their pages unloaded —, leave the
 * census (`forgetPageSlots`): their addresses, and each streaming page none of whose addresses
 * stays, its width. The pool frees their homes at its next layout (`GpuPageCache.letGo`), holes the
 * pages joining after them take, and the shape the pool's rule reads follows (`followShape`): a
 * cell of an assembly merged again and again holds the pool at one cell's bytes, where every merge
 * grew it for good.
 */
export function forgetCatalogueUnits(rt: WebgpuPagesRuntime, records: Iterable<PageRec>) {
  const gone = forgetPageSlots(rt.setup.census, records)
  if (!gone.length) return
  rt.gpu.cache?.letGo(gone)
  followShape(rt, NO_WIDTHS)
}

/** How many times records left the catalogue (`leaveCatalogue`): each names no source after it, so
 *  a page list it opens draws no node (`pagesNode`) — what the primed draw's set is read again by
 *  (`../render/primeFarField.ts`). */
let leaves = 0
export const catalogueLeaves = () => leaves

/** `pages`, which the catalogue took (`growCatalogue`), leave the session for good
 *  (`PageRec.left`) — their join refused once it took them, or their source or generation let go
 *  (`../../placement/append/classMoveParked.ts`) —: the census counts out the surfaces they wore
 *  (`ShadeCensus.count`), once each, so that the classes they drew under can be let go, and each
 *  wears the surface of no material from then on (`surfaceOf([])`), reads no vertex
 *  (`NO_ATTRIBUTES`) and names no source, letting go of its own and of the source it was drawn
 *  from — a world's batch, its entry, its material's copy and its graph, and the geometry whose
 *  attributes it read —, which the world dropped with the entry no batch wears and the resource no
 *  mesh draws. Their ranks stay until the next cut made beside packs the roots without theirs
 *  (`../../placement/ranks/compactSession.ts`), and the residency names a record of each address
 *  until a compaction finds none names it (`../../geometry/residency/pageUnits.ts`): a record that
 *  kept its attributes kept its geometry, every triangle of a mesh added then removed, for as long. */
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
    rec.attributes = NO_ATTRIBUTES
    rec.drawSource = undefined
  }
  leaves++
}

/** The pages of `cover` no holder keeps yet: one another join listed is held once that join has its
 *  pool, and never where that join is refused. A page given up, which the host could not read at the
 *  opening (`leaveRootCover`), has no holder either and is not asked again. */
export const unheldCover = ({ setup, services }: WebgpuPagesRuntime, cover: readonly PageRec[]) =>
  cover.filter(
    (page) =>
      !setup.bootstrapKey.holders[setup.tracking.keyOf(page)] && !services.residency.refused(page),
  )

/** The cover the roots added hold whatever the view, listed by the catalogue: the pool holds it
 *  beside its streaming slots. Their root pages join the catalogue's (`addRootUrls`). Returns the
 *  pages of it held by none yet (`unheldCover`), those another join on its way listed included. */
function growCover(rt: WebgpuPagesRuntime, roots: readonly ClusterRoot<PageRec>[]) {
  const { setup } = rt,
    cover = coverPagesOf(roots)
  for (const page of cover) {
    const address = pageAddress(page)
    if (setup.coverUrls.has(address)) continue
    setup.coverUrls.add(address)
    setup.rootUrls.add(address)
    setup.rootTally.cover(address)
    setup.bootstrap.push(page)
  }
  addRootUrls(roots, setup.rootUrls, setup.rootTally.root)
  return unheldCover(rt, cover)
}

/** The session holds `cover`, loaded before any other page as the open's cover is: one holder a
 *  page, none where another join gave it meanwhile (`unheldCover`). */
export function holdCatalogueCover(rt: WebgpuPagesRuntime, cover: readonly PageRec[]) {
  const unheld = unheldCover(rt, cover)
  if (!unheld.length) return
  rt.services.residencySets.holdCover(unheld, true)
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
