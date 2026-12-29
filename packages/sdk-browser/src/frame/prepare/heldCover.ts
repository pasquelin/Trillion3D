/**
 * THE ROOTS THE HELD HLOD CELLS ADD TO THE COVER (`../../geometry/residency/coverHolders.ts`): each
 * HLOD cell's actor's roots (`pack.rs`) in each bundle the cells start or stop holding
 * (`../../geometry/hlod/worldBundles.ts`), as the packed actors name them — those in at the open, and
 * each that comes with its cell's records or goes with them (`lateActors.ts`). Each move wakes the
 * next image, which loads them. A cell let go takes its roots out with it. A bundle whose read was
 * refused for good takes them out too, and gives them up (`residency`, `refuse`): they never come,
 * so the readable roots of their cell's actor draw without them; a cell holding that bundle anew
 * takes them back, and its read is asked again. The backend gone, the cover lets go of them all.
 */
import type { PageRec } from '../../geometry/selection/types.ts'
import type { BundleMove } from '../../geometry/hlod/worldBundles.ts'
import { isWorldRoot } from '../../geometry/dag/worlds/worldLinks.ts'
import type { WebgpuPagesCore } from '../backend/runtime.ts'
import type { WebgpuResidencySets } from '../../geometry/residency/sets.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { appendTo } from '../../../../math/src/sequence/counts.ts'

type Rt = Pick<WebgpuPagesCore, 'context' | 'layout' | 'signal' | 'run'>

/** The cover of a session's held cells: the roots of an actor that comes join it as its bundles
 *  stand, those of one that goes leave it. */
type HeldCover = {
  take(pages: readonly PageRec[]): void
  leave(pages: readonly PageRec[]): void
}
const covers = new WeakMap<object, HeldCover>()
/** The held cells' cover of `rt`, none where it draws no world. */
export const heldCoverOf = (rt: Pick<Rt, 'run'>) => covers.get(rt.run)

/** The pages of `pages` each bundle of the world's table holds for its cells (`PageRec.holder`). A
 *  record without a page is none: never held nor covered. */
function byBundle(pages: readonly PageRec[]) {
  const pagesOf = new Map<number, PageRec[]>()
  for (const page of pages)
    if (page.holder !== undefined && page.url) appendTo(pagesOf, page.holder, page)
  return pagesOf
}

/** Follows on `sets` the holders the world's held HLOD cells add to the root cover (see the
 *  module's note), till the backend ends. Nothing without a packed actor. */
export function coverHeldRoots(
  rt: Rt,
  sets: Pick<WebgpuResidencySets, 'holdCover'>,
  residency: { refuse(pages: readonly PageRec[], value: boolean): void },
) {
  const world = rt.context.worldRoots,
    // The placements of one actor share its records.
    actors = new Set(rt.layout.selectionRoots.flatMap((r) => (isWorldRoot(r) ? [r.pages] : [])))
  if (!world || !actors.size) return
  const pagesOf = byBundle([...actors].flat()),
    /** The bundles held now, those refused for good told so. */
    stands = new Map<number, BundleMove>()
  const cover = (bundle: number, move: BundleMove) => {
    if (move === 'released') stands.delete(bundle)
    else stands.set(bundle, move)
    const pages = pagesOf.get(bundle)
    if (!pages) return
    if (move !== 'released') residency.refuse(pages, move === 'failed')
    sets.holdCover(pages, move === 'held')
    rt.run.gate.resourcesChanged(CAUSE.worldCover)
  }
  const unwatch = world.watch(cover)
  covers.set(rt.run, {
    take(brought) {
      for (const [bundle, pages] of byBundle(brought)) {
        // Followed as this cover began: the cut adopted while the pool took them already named them.
        if (pagesOf.get(bundle)?.[0] === pages[0]) continue
        pagesOf.set(bundle, pages)
        const move = stands.get(bundle)
        if (move === 'failed') residency.refuse(pages, true)
        else if (move) cover(bundle, move)
      }
    },
    leave(gone) {
      for (const [bundle, pages] of byBundle(gone)) {
        if (stands.get(bundle) === 'held') sets.holdCover(pages, false)
        pagesOf.delete(bundle)
      }
    },
  })
  const end = () => {
    unwatch()
    for (const [bundle, move] of [...stands]) if (move === 'held') cover(bundle, 'released')
  }
  rt.signal.addEventListener('abort', end, { once: true })
}
