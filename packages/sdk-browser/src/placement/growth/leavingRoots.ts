import { partitionBy } from '../../../../math/src/select.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { leaveCatalogue } from '../../frame/prepare/catalogueGrowth.ts'
import { letSourceGo, releaseWebgpuPlacements } from '../append/webgpuRelease.ts'

/**
 * A SOURCE LET GO WHILE ITS ROOTS WAIT for the cut that takes them — a mesh handed over to its own
 * cut before any image drew its stand-in (`session/world/unseen.ts`) — leaves the wait. Its roots
 * joined all the same, drawn by no row and never let go, and were packed beside those that replaced
 * them: the 48 000 copies of a mesh, held twice, were past what the device holds, and nothing that
 * waited with them was drawn (#1606).
 */

/** A root or a blended copy, by the row that places it. */
type Placed = Pick<ClusterRoot<PageRec>, 'placement'>

/** The roots of the sources let go leave those waiting, with their blended copies, their records and
 *  the pages only they read. Not while a cut holds them in their order — the running one that took
 *  them in place, one made or landed beside it —: they leave as it is adopted (`letAdoptedGo`).
 *  True when any left. */
export function dropLeaving(rt: WebgpuPagesRuntime) {
  const growth = rt.growth
  if (!growth?.leaving?.size || growth.appended || growth.making || growth.ready) return false
  const { setup, layout } = rt,
    // One walk of each list, however many sources left: they hold every copy of the scene.
    gone = new Map([...growth.leaving].map(({ rows }) => [rows, [] as ClusterRoot<PageRec>[]])),
    stays = ({ placement }: Placed) => !placement || !gone.has(placement.rows)
  for (const list of [growth.roots, layout.selectionRoots])
    for (const root of list) if (root.placement) gone.get(root.placement.rows)?.push(root)
  for (const list of [growth.roots, growth.copies, setup.blendCopies])
    list.length = partitionBy<Placed>(list, list.length, stays)
  for (const source of growth.leaving) {
    const roots = gone.get(source.rows)!
    for (const { world } of roots) setup.pagedBlendCopies.delete(world)
    const records = new Set(roots.flatMap(({ pages }) => pages))
    // Their index bytes too, as a source's drawn (`letGoForGood`).
    for (const rec of records) rec.array = undefined
    leaveCatalogue(rt, records)
    letSourceGo(rt, source, roots)
  }
  growth.leaving = undefined
  return true
}

/** The sources let go while a cut held their roots, adopted now, leave as any the session draws. */
export function letAdoptedGo(rt: WebgpuPagesRuntime) {
  const leaving = rt.growth?.leaving
  if (!leaving) return
  rt.growth!.leaving = undefined
  for (const source of leaving) releaseWebgpuPlacements(rt, source)
}
