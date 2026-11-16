/**
 * A COMPACTION OF THE SESSION'S RANKS, between two images. A cut made beside the running one over
 * the roots that stay — those let go for good dropped (`ClusterRoot.left`), the order kept — is the
 * session's from the image that adopts it (`../webgpuGrownCut.ts`, `adoptGrownCut`), and before any
 * root joins, every table that names a root, a packed page or a transparent item by its rank follows
 * it there (`rankMap.ts`): the tables that hold ranks, each by its own rule (`holdRanks`); the
 * layout's lists, compacted in place — the readers built once hold them —, its packed bases posted
 * again and its instances indexed again; the host's ranks laid out again, whole; the catalogue
 * without the records let go (`compactCatalogue`), and the residency's keys, streaming pages and
 * request ranks no record names any more given back (`giveBackKeys`); the transparent pass's scene
 * buffers mounted over the items that stay (`followItemRanks`); the float pool's tail laid out
 * again over the deformation's records and result blocks that stay, what reads them pointed at them
 * (`placeDeformation`). Every reader that keeps what it read of the roots by their count or their
 * index reads them again (`ranksEpoch`, which a compaction alone moves, `rootIndex.revision`,
 * `rootWritten`). The tables a rank names are bounded
 * by the roots that stay and the room the cut keeps, whatever the joins and the leaves were.
 * O(roots + packed pages + records), once a compaction.
 */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import { postPackedBases } from '../../geometry/selection/placements.ts'
import { blendedPageCountOf } from '../../frame/prepare/layout.ts'
import { MATRIX_VALUES } from '../../../../math/src/batch/strides.ts'
import { partitionBy } from '../../../../math/src/select.ts'
import { rootWritten } from '../../geometry/selection/rootsRevision.ts'
import { forgetRowRoots } from '../update.ts'
import { compactCatalogue } from './compactCatalogue.ts'
import { giveBackKeys } from './compactKeys.ts'
import { placeDeformation } from '../../modules/deformation/engine.ts'
import { followItemRanks } from '../../blend/itemRanks.ts'
import {
  compactList,
  compactRuns,
  packedRenumbering,
  renumberHeld,
  renumberMarks,
  renumberingOf,
  type RankMap,
} from './rankMap.ts'

/** The ranks the session's roots, packed pages and transparent items take once a cut over `inCut`
 *  is the session's: the roots it holds stay, in their order, every other leaves. */
export function compactionOf(
  rt: Pick<WebgpuPagesRuntime, 'layout' | 'blendState'>,
  inCut: ReadonlySet<ClusterRoot<PageRec>>,
): RankMap {
  const { layout, blendState } = rt,
    roots = layout.selectionRoots
  const rootRanks = renumberingOf(roots.length, (old) => inCut.has(roots[old]))
  const packed = packedRenumbering(
    rootRanks,
    layout.placement.baseOfRoot,
    (old) => roots[old].pages.length,
    layout.packedPages.length,
  )
  const items = blendState.blendGpu
  return {
    roots: rootRanks,
    packed,
    items: renumberingOf(items.length, (old) => !items[old].left),
  }
}

/** The session's ranks follow `map` (see the module's note). */
export function compactSession(rt: WebgpuPagesRuntime, map: RankMap) {
  const { layout, setup, run } = rt,
    roots = layout.selectionRoots
  // Every table that holds ranks, while the old ranks and bases stand.
  renumberHeld(layout, map)
  compactRuns(layout.worldUpdates, map.roots, MATRIX_VALUES)
  renumberMarks(run.movedWorlds, map.roots)
  if (run.movedWorlds.since) renumberMarks(run.movedWorlds.since.ranks, map.roots)
  layout.clusters.renumberPages(map.packed)
  // The lists by rank, in place, and what is derived of them.
  compactList(roots, map.roots)
  setup.roots.length = partitionBy(setup.roots, setup.roots.length, (root) => !root.left)
  forgetRowRoots(roots)
  postPackedBases(roots, layout.placement)
  layout.clusters.instances.rebuild()
  layout.blendedPageCount = blendedPageCountOf(roots)
  compactCatalogue(rt)
  giveBackKeys(rt)
  setup.hostRanks.layOut(true)
  followItemRanks(rt, map.items)
  placeDeformation(rt, true)
  layout.rootsLeft -= map.roots.before - map.roots.kept
  // Every reader that kept what it read of the roots by their count or index reads them again.
  layout.ranksEpoch++
  layout.rootIndex.revision++
  rootWritten()
}
