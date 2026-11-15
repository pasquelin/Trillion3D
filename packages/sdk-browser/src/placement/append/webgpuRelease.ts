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
 * the same resource worn in another material — leaves them to it. Its covered pages lose the
 * holder their open or their join gave them (`holdCover`). Its pages leave the pool at once —
 * unpinned and unloaded, a slot or root grain free for the next, as a cell let go frees its root
 * pages (`../../geometry/residency/pinUpdater.ts`): no view draws them again —, the streamer's
 * catalogue with their cached bytes (`EngineContext.forgetPages`), and its records their index
 * bytes; each request is then dropped as an eviction drops it (`dropPage`). Its primitive leaves
 * the manifest, the indexes made over it and the collector's templates (`leavePrimitive`).
 */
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
import { shut } from '../growth/growthOf.ts'
import {
  forgetLandingAsk,
  pendingClassMoves,
  sourcePrimitive,
  sourcesJoining,
} from './classMoves.ts'
import { releaseParked, retire, type Ranked } from './classMoveParked.ts'
import { leaveManifest } from '../../scene/primitiveLookup.ts'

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
}

/** Whether a source the session draws, or one whose join is on its way, other than `source`
 *  draws `source`'s primitive: the pages its roots read are theirs too. */
export function primitiveShared(rt: WebgpuPagesRuntime, source: DrawSource) {
  const primitive = sourcePrimitive(rt, source)
  if (!primitive) return false
  for (const drawn of [rt.context.draws, sourcesJoining(rt)])
    for (const other of drawn)
      if (other !== source && sourcePrimitive(rt, other) === primitive) return true
  return false
}

/** The pages `roots` read let go: out of the cover — their holder let go where they took one
 *  (`held`) — and its list, the pool — their homes with them (`forgetCatalogueUnits`) —, the
 *  streamer's catalogue with their cached bytes, and the host's tables with their index bytes (see
 *  the module's note). */
function letPagesGo(rt: WebgpuPagesRuntime, roots: readonly ClusterRoot<PageRec>[], held: boolean) {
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
  rt.context.forgetPages?.([...urls])
  for (const url of requests) dropPage(rt, url)
}

/** `source`'s primitive, which no source the session draws or joins draws any more
 *  (`primitiveShared`), leaves the manifest and every index made over it (`leaveManifest`: the
 *  finder, the object each page url belongs to) and the collector's templates: the manifest holds
 *  what the session draws, however many sources joined and left — where each one's primitive, its
 *  tree for the rays and its culling nodes, stayed for the session's life. A source that draws it
 *  later joins it anew, its pages admitted again (`webgpuAppend.ts`, `addWebgpuPlacements`), as
 *  they were let go with it. */
export function leavePrimitive(rt: WebgpuPagesRuntime, source: DrawSource) {
  const primitive = sourcePrimitive(rt, source)
  if (primitive && leaveManifest(rt.context.metadata.primitives, primitive))
    rt.setup.collector.forget(primitive)
}

/** The session draws `source` no more: its roots are parked for good and its records leave, and a
 *  class move of it in flight with them — let go before the catalogue takes its new generation, or
 *  that generation left out as it lands (`classMove.ts`). The pages its roots read are let go too,
 *  and its primitive (`leavePrimitive`), unless another source draws it (`primitiveShared`): a mesh
 *  handed over to another material wears the resource it wore, its new source the pages of the old
 *  one. Nothing on a session that holds no GPU cut. */
export function releaseWebgpuPlacements(rt: WebgpuPagesRuntime, source: DrawSource) {
  if (shut(rt) || !rt.run.gpuSelection) return
  // No longer among what the session draws: its materials leave the scene's table.
  const { draws } = rt.context
  const listed = draws.indexOf(source)
  if (listed >= 0) draws.splice(listed, 1)
  const move = pendingClassMoves(rt)?.get(source)
  if (move) move.left = true
  forgetLandingAsk(rt, source)
  // The generations a class move parked go with it.
  releaseParked(rt, source)
  const ranked = rootsOf(rt, source)
  if (!ranked.length) return
  // Parked for good, as a generation a class move left is: its blend items drawn and counted by
  // the transparent pass no more — the pass off with the last —, nothing walked of it each frame,
  // its records out of the residency and the census (`letGoForGood`).
  retire(rt, [{ roots: ranked }])
  if (primitiveShared(rt, source)) return
  const roots = ranked.map(({ root }) => root)
  letPagesGo(rt, roots, true)
  leavePrimitive(rt, source)
}

/**
 * A join the catalogue took and then refused (`webgpuAppend.ts`, `leftRefused`) lets go of the
 * pages its `roots` brought as a released source does (`letPagesGo`): out of the cover and its
 * list, the pool, the streamer's catalogue and the host's tables — the cover it grew, `cover`, took
 * no holder, being refused before it was held; a page covered before it, the holder of the source
 * that left it to the join as it left (`releaseWebgpuPlacements`, the join among those of its
 * primitive), let go with it, where it kept the page pinned in the pool for the session —; unless
 * the session draws its primitive still, from `source` itself — the generation a class move asked
 * of a source it draws — or from another source, drawn or on its way (`primitiveShared`). `source`
 * none: the world DAG's records, its own pages.
 */
export function letRefusedPagesGo(
  rt: WebgpuPagesRuntime,
  roots: readonly ClusterRoot<PageRec>[],
  source: DrawSource | undefined,
  cover: readonly PageRec[],
) {
  if (source && (rt.context.draws.includes(source) || primitiveShared(rt, source))) return
  const { coverUrls } = rt.setup,
    grown = new Set(cover.map(pageAddress))
  const left = coverPagesOf(roots).filter((page) => {
    const address = pageAddress(page)
    return coverUrls.has(address) && !grown.has(address)
  })
  if (left.length) rt.services.residencySets.holdCover(left, false)
  letPagesGo(rt, roots, false)
}
