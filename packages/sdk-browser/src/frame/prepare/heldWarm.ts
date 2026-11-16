/**
 * THE WARM-UP OF THE CELL FILES HELD UNDER AN ACTOR. A file loaded while the actor drawn over its
 * HLOD 0 cell stands for it waits for its cell to show (`../../geometry/dag/worlds/worldHeld.ts`):
 * nothing of it is drawn, so the cut asks none of its pages, and its sources would show their root
 * cover in the image its cell swaps in, near the eye, till the views' requests come back.
 *
 * Meanwhile, each image (`warmHeldFiles`), its placements ask their geometry as a warming actor
 * does (`hlodWarm.ts`), seen and bounded as it is: only those whose world box the drawn view's
 * frustum meets (`hlodWarmView.ts`) — a held file is wished, so it lies within its main grid's
 * loading range —, nearest first, a primitive once, through its nearest placement — every
 * placement of a primitive reads the same records, so the same streaming pages —: the pages of its
 * first `PREFETCH_BUNDLES` bundles past its root cover (`hlodWarmBundles.ts`, `rootCover.ts`), the
 * coarsest levels first, ahead of the views' requests, for `HlodWarmup.frames` updates of the
 * streaming (`../../geometry/residency/pageRequests.ts`, `prefetch`), asked again once that ask is
 * spent while it stays held. An image asks at most `PREFETCH_BUNDLES` bundles, what one warming
 * actor asks, in one ask; a primitive that does not fit asks at a next image. Nothing waits on it:
 * the cell swaps in as its load allows (`../../geometry/dag/worlds/worldFollow.ts`). Off with the
 * warm-up's geometry (`hlodWarmup`, `hlodWarmupGeometry`, of no frame).
 *
 * Cost, while a file is held: per image, a box test per placement held whose primitive is not
 * asking, a sort of the primitives seen, and one page list asked; at a still view, where no file
 * is held, none.
 */
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import type { WorldCells } from '../../geometry/dag/worlds/worldCells.ts'
import { rootWorldBox } from '../../geometry/selection/rootWorld.ts'
import { entryOf } from '../../../../math/src/sequence/counts.ts'
import { settingsOf } from './hlodWarm.ts'
import { PREFETCH_BUNDLES, firstBundles } from './hlodWarmBundles.ts'
import { createViewPixels, type ViewPixels } from './hlodWarmView.ts'
import { rootBundles } from './rootCover.ts'

type Pages = readonly PageRec[]
/** What a held placement of a primitive asks: its ranks, and the bundles they lie in. */
type Warm = { ranks: readonly number[]; bundles: number }
/** A primitive seen this image: its nearest placement held, and how far that one lies. */
type Seen = { w: number; distance: number }
/** A runtime's drawn view, the primitives seen this image, and each primitive whose ask runs, with
 *  that ask — spent once its `left` is 0, let go then: none is kept past its ask. */
type Held = {
  view: ViewPixels
  seen: Map<Pages, Seen>
  asking: Map<Pages, { readonly left: number }>
}

/** Per primitive's pages, what a held placement of it asks (`warmOf`). */
const warms = new WeakMap<Pages, Warm>()
/** Per runtime, its held files' warm-up. */
const helds = new WeakMap<WebgpuPagesRuntime, Held>()

/** What a held placement of the primitive of `pages` asks: the ranks of its first bundles past its
 *  root cover — the bundles holding a root (`rootBundles`) —, the coarsest levels first
 *  (`firstBundles`), and how many bundles they lie in. */
function makeWarm(pages: Pages): Warm {
  const covered = rootBundles(pages)
  const past = pages.flatMap((page, rank) =>
    page.streamUrl === undefined || covered.has(page.streamUrl) ? [] : [rank],
  )
  past.sort((a, b) => (pages[b].level ?? 0) - (pages[a].level ?? 0))
  const ranks = firstBundles(past, (rank) => pages[rank].streamUrl)
  return { ranks, bundles: new Set(ranks.map((rank) => pages[rank].streamUrl)).size }
}

/** What a held placement of the primitive of `pages` asks (`makeWarm`), made once per pages. */
const warmOf = (pages: Pages) => entryOf(warms, pages, makeWarm)

/** A runtime's held files' warm-up: nothing seen, nothing asking. */
const makeHeld = (rt: WebgpuPagesRuntime): Held => ({
  view: createViewPixels(rt),
  seen: new Map(),
  asking: new Map(),
})

/** The nearer first. */
const byDistance = ([, a]: [Pages, Seen], [, b]: [Pages, Seen]) => a.distance - b.distance

/** Into `seen`, the primitives of `world`'s placements held that ask now — no ask of theirs
 *  running, pages past their root cover to ask — whose world box the drawn view sees, each at its
 *  nearest such placement. */
function seeHeld(
  rt: WebgpuPagesRuntime,
  world: Pick<WorldCells, 'heldPlacements'>,
  { view, seen, asking }: Held,
) {
  const roots = rt.layout.selectionRoots
  let looked = false
  if (seen.size) seen.clear()
  world.heldPlacements((w) => {
    const root = roots[w]
    if (root?.packedBase === undefined || asking.has(root.pages)) return
    const box = rootWorldBox(root)
    if (!box || !warmOf(root.pages).ranks.length) return
    if (!looked) view.seeView()
    looked = true
    if (!(view.pixelsOf(box) > 0)) return
    const distance = view.distanceTo(box),
      known = seen.get(root.pages)
    if (!known) seen.set(root.pages, { w, distance })
    else if (distance < known.distance) {
      known.w = w
      known.distance = distance
    }
  })
}

/** The primitives `seen`, nearest first, ask their pages through the placement each was seen at,
 *  as many as their bundles fit in `PREFETCH_BUNDLES` — the nearest always does —, in one ask of
 *  `frames` updates, each asking under it (`asking`). */
function askNearest(rt: WebgpuPagesRuntime, { seen, asking }: Held, frames: number) {
  if (!seen.size) return
  const roots = rt.layout.selectionRoots,
    pages: number[] = [],
    asked: Pages[] = []
  let bundles = 0
  for (const [own, { w }] of [...seen].sort(byDistance)) {
    const warm = warmOf(own)
    if (bundles + warm.bundles > PREFETCH_BUNDLES) continue
    bundles += warm.bundles
    const base = roots[w].packedBase!
    for (const rank of warm.ranks) pages.push(base + rank)
    asked.push(own)
  }
  const ask = rt.services.residency.prefetch(pages, frames)
  for (const own of asked) asking.set(own, ask)
}

/** The placements of `rt`'s cut held under an actor (`WorldCells.heldPlacements`) that the drawn
 *  view sees ask their geometry, nearest first, `PREFETCH_BUNDLES` bundles an image at most; none
 *  while the warm-up asks no geometry, or for a cut that packs no world DAG. */
export function warmHeldFiles(rt: WebgpuPagesRuntime) {
  const world = rt.run.gpuSelection?.world
  if (!world) return
  const { enabled, frames, geometry } = settingsOf(rt)
  if (!enabled || frames === 0 || !geometry) return
  const held = entryOf(helds, rt, makeHeld)
  // A spent ask lets its primitives go: they ask again.
  if (held.asking.size)
    for (const [own, ask] of held.asking) if (ask.left <= 0) held.asking.delete(own)
  seeHeld(rt, world, held)
  askNearest(rt, held, frames)
}
