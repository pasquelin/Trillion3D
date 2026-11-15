/**
 * THE WARM-UP OF THE CELL FILES HELD UNDER AN ACTOR. A file loaded while the actor drawn over its
 * HLOD 0 cell stands for it waits for its cell to show (`../../geometry/dag/worlds/worldHeld.ts`):
 * nothing of it is drawn, so the cut asks none of its pages, and its sources would show their root
 * cover in the image its cell swaps in, near the eye, till the views' requests come back. Meanwhile
 * each of its placements asks its geometry as an actor warming does (`hlodWarm.ts`): the pages of
 * its first `PREFETCH_BUNDLES` bundles past its root cover (`rootCover.ts`), the coarsest levels
 * first, ahead of the views' requests, the nearer their end the higher
 * (`../../geometry/residency/pageRequests.ts`, `prefetch`), for `HlodWarmup.frames` updates of the
 * streaming, asked again as they run out while it stays held. Nothing waits on it: the cell swaps
 * in as its load allows (`../../geometry/dag/worlds/worldFollow.ts`). Off with the warm-up's
 * geometry (`hlodWarmup`, `hlodWarmupGeometry`, of no frame).
 *
 * Cost: per image, one walk of the files held and their placements; per placement asked, its page
 * list, made once per primitive's pages.
 */
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import { PREFETCH_BUNDLES, settingsOf } from './hlodWarm.ts'
import { rootBundles } from './rootCover.ts'

/** Per primitive's pages, the ranks a held placement of it asks (`warmRanks`). */
const ranksOf = new WeakMap<readonly PageRec[], readonly number[]>()
/** Per placement's root, the main image it last asked at. */
const askedAt = new WeakMap<object, number>()

/** The ranks of a primitive's `pages` a held placement asks: those of its first `PREFETCH_BUNDLES`
 *  bundles past its root cover — the bundles holding a root (`rootBundles`) —, the coarsest levels
 *  first; made once per pages. */
function warmRanks(pages: readonly PageRec[]) {
  const known = ranksOf.get(pages)
  if (known) return known
  const covered = rootBundles(pages)
  const past = pages.flatMap((page, rank) =>
    page.streamUrl === undefined || covered.has(page.streamUrl) ? [] : [rank],
  )
  past.sort((a, b) => (pages[b].level ?? 0) - (pages[a].level ?? 0))
  const bundles = new Set<string>(),
    ranks: number[] = []
  for (const rank of past) {
    const bundle = pages[rank].streamUrl!
    if (!bundles.has(bundle) && bundles.size === PREFETCH_BUNDLES) continue
    bundles.add(bundle)
    ranks.push(rank)
  }
  ranksOf.set(pages, ranks)
  return ranks
}

/** Each placement of `rt`'s cut held under an actor (`WorldCells.heldPlacements`) asks its
 *  geometry (`warmRanks`), once every `HlodWarmup.frames` main images, for as many updates of the
 *  streaming; none while the warm-up asks no geometry, or for a cut that packs no world DAG. */
export function warmHeldFiles(rt: WebgpuPagesRuntime) {
  const world = rt.run.gpuSelection?.world
  if (!world) return
  const { enabled, frames, geometry } = settingsOf(rt)
  if (!enabled || frames === 0 || !geometry) return
  const now = rt.views.mainImages,
    roots = rt.layout.selectionRoots,
    { residency } = rt.services
  world.heldPlacements((w) => {
    const root = roots[w]
    const base = root?.packedBase
    if (!root || base === undefined || (askedAt.get(root) ?? -frames) + frames > now) return
    askedAt.set(root, now)
    const ranks = warmRanks(root.pages)
    if (ranks.length)
      residency.prefetch(
        ranks.map((rank) => base + rank),
        frames,
      )
  })
}
