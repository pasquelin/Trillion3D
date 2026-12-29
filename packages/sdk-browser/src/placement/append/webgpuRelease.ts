/**
 * A SOURCE LEAVES THE WEBGPU SESSION IN PLACE, every row of it parked for good by its owner — a mesh
 * handed over to the resource its content was cut into again, or to another material
 * (`session/world/seats.ts`, `handOver`). Its roots keep their ranks, parked for good as a
 * generation a class move left is (`retire`), as a parked row's do, until the next cut made beside
 * packs the roots without them (`../ranks/compactSession.ts`); its blend items leave the transparent
 * pass, and its records leave the residency and the census, with the classes they wore
 * (`classMoveParked.ts`, `letGoForGood`).
 * The last source the session draws a primitive from lets go of the pages its roots read as the
 * session lets go of any page it no longer asks for; one whose primitive another source draws —
 * the same resource worn in another material — leaves them to it, and one whose primitive only
 * first joins on their way draw hands them to those joins (`handToJoins`): the one that lands
 * draws them, the last refused lets them go (`letHandedGo`). Its covered pages lose the
 * holder their open or their join gave them (`holdCover`). Its pages leave the pool at once —
 * unpinned and unloaded, a slot or root grain free for the next, as a cell let go frees its root
 * pages (`../../geometry/residency/pinUpdater.ts`): no view draws them again —, the streamer's
 * catalogue with their cached bytes (`EngineContext.forgetPages`), and its records their index
 * bytes; each request is then dropped as an eviction drops it (`dropPage`). Its primitive leaves
 * the manifest, the indexes made over it and the collector's templates (`leavePrimitive`), and the
 * bundles that carry its pages the streamer's catalogue, unless anything else reads them
 * (`forgetPrimitivePages`).
 */
import type { Primitive } from '../../../../sdk-core/src/contracts/geometry.ts'
import type { DrawSource } from '../../geometry/selection/drawSource.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { coverPagesOf, leaveRootCover } from '../../frame/prepare/rootCover.ts'
import { forgetCatalogueUnits } from '../../frame/prepare/catalogueGrowth.ts'
import { pageAddress } from '../../geometry/rows/page/pageSlots.ts'
import { pageRequestUrl } from '../../geometry/selection/requests.ts'
import { dropPage } from '../../frame/io/pageApi.ts'
import { rootsOfRows } from '../update.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { leavesWaiting, shut } from '../growth/growthOf.ts'
import {
  forgetLandingAsk,
  pendingClassMoves,
  sourcePrimitive,
  sourcesJoining,
} from './classMoves.ts'
import { releaseParked, retire, type Ranked } from './classMoveParked.ts'
import { leaveManifest } from '../../scene/primitiveLookup.ts'
import { manifestUrlCount, primitivePages } from '../../scene/manifestPageIndex.ts'

/** Roots of a primitive only first joins on their way draw, and whether their cover took a holder:
 *  a source's let go meanwhile, the one its own join or the open gave it; none, a refused join's. */
type Handed = { roots: readonly ClusterRoot<PageRec>[]; held: boolean }

/** The roots of the sources let go (`releaseWebgpuPlacements`) and of the joins refused
 *  (`letRefusedPagesGo`) while only first joins of their primitive on their way drew it besides
 *  them, by primitive: the pages they read, no source the session draws reading them, handed to
 *  those joins. The join that lands draws them, the last refused lets them go (`joinEnded`). Made
 *  at the first. */
const handed = new WeakMap<WebgpuPagesRuntime, Map<Primitive, Handed[]>>()

/** The roots that read a row of `source`, one per row a root reads, with their ranks. */
const rootsOf = (rt: WebgpuPagesRuntime, { rows }: DrawSource): Ranked[] =>
  rows ? rootsOfRows(rt.layout.selectionRoots, rows).map(({ root, rank }) => ({ root, rank })) : []

/** The pages `roots` read, each once: their placements share their records. */
function recordsOf(roots: readonly ClusterRoot<PageRec>[]) {
  const records = new Set<PageRec>()
  for (const { pages } of roots) for (const page of pages) records.add(page)
  return records
}

/** `roots`' covered pages leave the cover and its list (`leaveRootCover`): one holder each, the
 *  one their open or join gave, where they took one (`held`). */
function uncover(rt: WebgpuPagesRuntime, roots: readonly ClusterRoot<PageRec>[], held: boolean) {
  const { coverUrls } = rt.setup
  const cover = coverPagesOf(roots).filter((page) => coverUrls.has(pageAddress(page)))
  if (!cover.length) return
  leaveRootCover(rt.setup, rt.services.residencySets, cover, held)
  rt.run.gate.resourcesChanged(CAUSE.catalogueCover)
}

/** The pool lets go of `address` now — unpinned, unloaded, its slot or root grain free —, and the
 *  catalogue's cover and root pages of it: no view draws it again. */
function unpool(rt: WebgpuPagesRuntime, address: string) {
  const cache = rt.gpu.cache,
    { coverUrls, rootUrls } = rt.setup
  cache?.unpin(address)
  if (cache?.get(address)) cache.unload(address)
  // After the unload: the pool reads both sets (`../../frame/prepare/cache.ts`).
  coverUrls.delete(address)
  rootUrls.delete(address)
  rt.setup.rootTally.leave(address)
}

/** Which sources other than `source` draw `source`'s primitive: `'drawn'`, one the session draws;
 *  `'joining'`, only sources whose first join is on its way; none where no other does. */
function sharerOf(rt: WebgpuPagesRuntime, source: DrawSource): 'drawn' | 'joining' | undefined {
  const primitive = sourcePrimitive(rt, source)
  if (!primitive) return undefined
  const drawIt = (sources: Iterable<DrawSource>) => {
    for (const other of sources)
      if (other !== source && sourcePrimitive(rt, other) === primitive) return true
    return false
  }
  if (drawIt(rt.context.draws)) return 'drawn'
  return drawIt(sourcesJoining(rt)) ? 'joining' : undefined
}

/** Whether a source the session draws, or one whose join is on its way, other than `source`
 *  draws `source`'s primitive: the pages its roots read are theirs too. */
const primitiveShared = (rt: WebgpuPagesRuntime, source: DrawSource) =>
  sharerOf(rt, source) !== undefined

/** The roots of `source`, let go or refused while only first joins of its primitive on their way
 *  draw it (`sharerOf`), handed to those joins (`handed`). */
function handToJoins(rt: WebgpuPagesRuntime, source: DrawSource, roots: Handed) {
  const primitive = sourcePrimitive(rt, source)!
  let byPrimitive = handed.get(rt)
  if (!byPrimitive) handed.set(rt, (byPrimitive = new Map()))
  const before = byPrimitive.get(primitive)
  if (before) before.push(roots)
  else byPrimitive.set(primitive, [roots])
}

/** The roots handed to the joins of `source`'s primitive (`handToJoins`), taken: held no more. */
function takeHanded(rt: WebgpuPagesRuntime, source: DrawSource) {
  const byPrimitive = handed.get(rt),
    primitive = sourcePrimitive(rt, source)
  if (!byPrimitive || !primitive) return undefined
  const roots = byPrimitive.get(primitive)
  byPrimitive.delete(primitive)
  return roots
}

/** The pages handed to the joins of `source`'s primitive, which none of them draws, let go as the
 *  source that handed them would have let them go (`letPagesGo`), the holder it left their cover
 *  with them, in the order handed: a source the session drew hands its own before a join refused
 *  after it. Nothing of a session shut: its pool is gone. */
function letHandedGo(rt: WebgpuPagesRuntime, source: DrawSource) {
  const all = takeHanded(rt, source)
  if (all && !shut(rt)) for (const { roots, held } of all) letPagesGo(rt, roots, held)
}

/** The pages `roots` read let go: out of the cover — their holder let go where they took one
 *  (`held`) — and its list, the pool — their homes with them (`forgetCatalogueUnits`) —, the
 *  streamer's catalogue with their cached bytes, and the host's tables with their index bytes (see
 *  the module's note). */
export function letPagesGo(
  rt: WebgpuPagesRuntime,
  roots: readonly ClusterRoot<PageRec>[],
  held: boolean,
  forget = true,
) {
  uncover(rt, roots, held)
  const requests = new Set<string>(),
    urls = new Set<string>(),
    records = recordsOf(roots)
  const { sourceBytes } = rt.setup
  for (const rec of records) {
    const address = pageAddress(rec)
    requests.add(pageRequestUrl(rec))
    urls.add(rec.url)
    if (rec.geometryPage) urls.add(rec.geometryPage.url)
    sourceBytes.delete(address)
    unpool(rt, address)
  }
  forgetCatalogueUnits(rt, records)
  // An HLOD actor's stay in the streamer's catalogue while a hold keeps its cell's head, which takes
  // them out as it leaves (`../../geometry/hlod/worldHeadReads.ts`).
  if (forget) rt.context.forgetPages?.([...urls])
  for (const url of requests) dropPage(rt, url)
}

/** Whether a record of the catalogue reads `url` still: a record is the page at that address — its
 *  records' to let go (`letPagesGo`), or one the session draws —, or one not let go
 *  (`PageRec.left`) asks for it (`byUrl`): the bundle it lies in, a world DAG record's among them. A
 *  bundle only records let go ask for — a released source's, a refused join's — is read no more. */
function readStill({ setup }: WebgpuPagesRuntime, url: string) {
  if (setup.tracking.pageCatalogIds.has(url)) return true
  return !!setup.byUrl.get(url)?.some((rec) => !rec.left)
}

/**
 * The pages `primitive` is read through (`primitivePages`), which left the manifest with its last
 * source, let go or refused (`leavePrimitive`), out of the streamer's catalogue with their cached
 * bytes (`EngineContext.forgetPages`): admitted as it joined the manifest (`addWebgpuPlacements`),
 * the bundles its records lie in — and its pages, where its records never reached the catalogue —
 * stayed catalogued for the session, their table bytes held, each cooked mesh added and removed so
 * one more entry a bundle. A page a record of the catalogue reads still stays (`readStill`); one
 * another primitive of the manifest is read through stays too (`manifestUrlCount`): an address two
 * primitives name (`catalogueRefusal`) is the other's, the primitives of one container share their
 * bundles, and a join of another on its way reads its pages through the streamer's catalogue. The
 * count follows the manifest's joins and leaves: a leave costs its own pages, never a walk of the
 * others' — a cell merged again at each switch of a city's lamps walked every page of the city.
 */
function forgetPrimitivePages(rt: WebgpuPagesRuntime, primitive: Primitive) {
  const { context } = rt
  if (!context.forgetPages) return
  const named = manifestUrlCount(context.metadata.primitives),
    urls = new Set<string>()
  for (const { url } of primitivePages(primitive))
    if (!named(url) && !readStill(rt, url)) urls.add(url)
  if (urls.size) context.forgetPages([...urls])
}

/** `source`'s primitive, which no source the session draws or joins draws any more
 *  (`primitiveShared`), leaves the manifest and every index made over it (`leaveManifest`: the
 *  finder, the object each page url belongs to), the collector's templates, and the streamer's
 *  catalogue the pages it is read through (`forgetPrimitivePages`): the manifest holds what the
 *  session draws, however many sources joined and left — where each one's primitive, its tree for
 *  the rays and its culling nodes, stayed for the session's life. A source that draws it later
 *  joins it anew, its pages admitted again (`webgpuAppend.ts`, `addWebgpuPlacements`), as they were
 *  let go with it. */
function leavePrimitive(rt: WebgpuPagesRuntime, source: DrawSource) {
  const primitive = sourcePrimitive(rt, source)
  if (!primitive || !leaveManifest(rt.context.metadata.primitives, primitive)) return
  rt.setup.collector.forget(primitive)
  forgetPrimitivePages(rt, primitive)
}

/** The session draws `source` no more: its roots are parked for good and its records leave, and a
 *  class move of it in flight with them — let go before the catalogue takes its new generation, or
 *  that generation left out as it lands (`classMove.ts`). The pages its roots read are let go too,
 *  and its primitive (`leavePrimitive`), unless another source draws it (`sharerOf`): a mesh
 *  handed over to another material wears the resource it wore, its new source the pages of the old
 *  one. A source the session draws holds them from then on; first joins on their way alone, they
 *  are handed (`handToJoins`), which nothing else would let go of. Nothing on a session that holds
 *  no GPU cut. */
export function releaseWebgpuPlacements(rt: WebgpuPagesRuntime, source: DrawSource) {
  if (shut(rt)) return
  const move = pendingClassMoves(rt)?.get(source)
  // The generation a class move brings is left out as it lands (`classMoveSettle.ts`).
  const waits = !move && leavesWaiting(rt, source)
  if (!rt.run.gpuSelection && !waits) return
  // No longer among what the session draws: its materials leave the scene's table.
  const { draws } = rt.context
  const listed = draws.indexOf(source)
  if (listed >= 0) draws.splice(listed, 1)
  if (move) move.left = true
  forgetLandingAsk(rt, source)
  // The generations a class move parked go with it.
  releaseParked(rt, source)
  const ranked = rootsOf(rt, source)
  // Parked for good, as a generation a class move left is: its blend items drawn and counted by
  // the transparent pass no more — the pass off with the last —, nothing walked of it each frame,
  // its records out of the residency and the census (`letGoForGood`).
  if (ranked.length) retire(rt, [{ roots: ranked }])
  // The pages go with its last roots (`../growth/leavingRoots.ts`).
  if (ranked.length && !waits)
    letSourceGo(
      rt,
      source,
      ranked.map(({ root }) => root),
    )
}

/** The pages `roots`, all `source` had, read are let go, and its primitive, unless another source
 *  draws it (`sharerOf`). */
export function letSourceGo(
  rt: WebgpuPagesRuntime,
  source: DrawSource,
  roots: readonly ClusterRoot<PageRec>[],
) {
  const sharer = sharerOf(rt, source)
  if (sharer === 'joining') handToJoins(rt, source, { roots, held: true })
  if (sharer) return
  letPagesGo(rt, roots, true)
  leavePrimitive(rt, source)
}

/**
 * The first join of `source` ended (`webgpuAppend.ts`, `addWebgpuPlacements`), `landed` or not.
 * Landed, it draws its primitive: the pages handed to its joins (`handToJoins`) are its own, their
 * holder let go with them as it leaves (`uncover`), its own cover having taken one only where they
 * had none. Refused or thrown, with no other source drawing its primitive or joining with it
 * (`primitiveShared`), they go as the leave of the source that handed them would have let them go
 * (`letHandedGo`) — where they stayed covered, pinned in the pool and their key never given back,
 * for the session —, and the primitive leaves the manifest, its pages the streamer's catalogue
 * (`leavePrimitive`): asked again, the join brings it anew.
 */
export function joinEnded(rt: WebgpuPagesRuntime, source: DrawSource, landed: boolean) {
  if (landed) return void takeHanded(rt, source)
  if (primitiveShared(rt, source)) return
  letHandedGo(rt, source)
  leavePrimitive(rt, source)
}

/**
 * A join the catalogue took and then refused (`webgpuAppend.ts`, `leftRefused`) lets go of the
 * pages its `roots` brought as a released source does (`letPagesGo`): out of the cover and its
 * list, the pool, the streamer's catalogue and the host's tables — its cover took no holder, being
 * refused before it was held —; unless the session draws its primitive still, from `source` itself
 * — the generation a class move asked of a source it draws — or from another source. Joins of it on
 * their way alone, the pages are handed to them (`handToJoins`): one of them may have found them in
 * the catalogue, and the last refused lets them go, itself refused maybe before the catalogue took
 * its own. The pages a source that left handed to its join go first, with the holder that source
 * left their cover (`letHandedGo`): its own let go first would take their addresses out of the
 * cover (`unpool`), where the handed ones' holder is read (`uncover`).
 * `source` none: the world DAG's records, its own pages.
 */
export function letRefusedPagesGo(
  rt: WebgpuPagesRuntime,
  roots: readonly ClusterRoot<PageRec>[],
  source: DrawSource | undefined,
) {
  if (source) {
    const sharer = rt.context.draws.includes(source) ? 'drawn' : sharerOf(rt, source)
    if (sharer === 'joining') handToJoins(rt, source, { roots, held: false })
    if (sharer) return
    letHandedGo(rt, source)
  }
  letPagesGo(rt, roots, false)
}
