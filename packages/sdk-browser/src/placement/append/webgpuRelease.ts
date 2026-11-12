/**
 * A SOURCE LEAVES THE WEBGPU SESSION IN PLACE: the last source the session draws a primitive
 * from, every row of it parked for good by its owner — a mesh handed over to the resource its
 * content was cut into again (`session/world/seats.ts`, `handOver`) —, lets go of the pages its
 * roots read as the session lets go of any page it no longer asks for. Its covered pages lose the
 * holder their open or their join gave them (`holdCover`). Its pages leave the pool at once —
 * unpinned and unloaded, a slot or root grain free for the next, as a cell let go frees its root
 * pages (`../../geometry/residency/pinUpdater.ts`): no view draws them again —, the streamer's
 * catalogue with their cached bytes (`EngineContext.forgetPages`), and its records their index
 * bytes; each request is then dropped as an eviction drops it (`dropPage`). Its roots keep their
 * ranks, parked for good as a generation a class move left is (`retire`): the cut's tables only grow
 * (`../webgpuGrownCut.ts`), as a parked row's do, and its blend items leave the transparent pass.
 */
import type { DrawSource } from '../../geometry/selection/drawSource.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { coverPagesOf } from '../../frame/prepare/rootCover.ts'
import { pageAddress } from '../../geometry/rows/page/pageSlots.ts'
import { pageRequestUrl } from '../../geometry/selection/requests.ts'
import { dropPage } from '../../frame/io/pageApi.ts'
import { rootsOfRows } from '../update.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { shut } from '../growth/growthOf.ts'
import { forgetLandingAsk, pendingClassMoves } from './classMoves.ts'
import { releaseParked, retire, type Ranked } from './classMoveParked.ts'

/** The roots that read a row of `source`, one per row a root reads, with their ranks. */
const rootsOf = (rt: WebgpuPagesRuntime, { rows }: DrawSource): Ranked[] =>
  rows ? rootsOfRows(rt.layout.selectionRoots, rows).map(({ root, rank }) => ({ root, rank })) : []

/** The pages `roots` read, each once: their placements share their records. */
function recordsOf(roots: readonly ClusterRoot<PageRec>[]) {
  const records = new Set<PageRec>()
  for (const { pages } of roots) for (const page of pages) records.add(page)
  return records
}

/** `roots`' covered pages leave the cover: one holder each, the one their open or join gave. */
function uncover(rt: WebgpuPagesRuntime, roots: readonly ClusterRoot<PageRec>[]) {
  const { coverUrls } = rt.setup
  const cover = coverPagesOf(roots).filter((page) => coverUrls.has(pageAddress(page)))
  if (!cover.length) return
  rt.services.residencySets.holdCover(cover, false)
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

/** The session draws `source` no more, nor any other source of its primitive: the pages its roots
 *  read are let go (see the module's note), and a class move of it in flight with them — let go
 *  before the catalogue takes its new generation, or that generation left out as it lands
 *  (`classMove.ts`). Nothing on a session that holds no GPU cut. */
export function releaseWebgpuPlacements(rt: WebgpuPagesRuntime, source: DrawSource) {
  if (shut(rt) || !rt.run.gpuSelection) return
  // No longer among what the session draws: its materials leave the scene's table.
  const { draws } = rt.context
  const listed = draws.indexOf(source)
  if (listed >= 0) draws.splice(listed, 1)
  const move = pendingClassMoves(rt)?.get(source)
  if (move) move.left = true
  forgetLandingAsk(rt, source)
  // The generations a class move parked let go of their pages' bytes with it.
  releaseParked(rt, source)
  const ranked = rootsOf(rt, source),
    roots = ranked.map(({ root }) => root)
  if (!roots.length) return
  // Parked for good, as a generation a class move left is: its blend items drawn and counted by
  // the transparent pass no more — the pass off with the last —, nothing walked of it each frame.
  retire(rt, [{ roots: ranked }])
  uncover(rt, roots)
  const records = recordsOf(roots),
    requests = new Set<string>(),
    urls = new Set<string>()
  const { sourceBytes } = rt.setup
  for (const rec of records) {
    const address = pageAddress(rec)
    requests.add(pageRequestUrl(rec))
    urls.add(rec.url)
    if (rec.geometryPage) urls.add(rec.geometryPage.url)
    rec.array = undefined
    sourceBytes.delete(address)
    unpool(rt, address)
  }
  rt.context.forgetPages?.([...urls])
  for (const url of requests) dropPage(rt, url)
}
