/**
 * THE WARM-UP OF THE CELL FILES HELD UNDER AN ACTOR. A file loaded while the actor drawn over its
 * HLOD 0 cell stands for it waits for its cell to show (`../../geometry/dag/worlds/worldHeld.ts`):
 * nothing of it is drawn, so the cut asks none of its pages, and its sources would show their root
 * cover in the image its cell swaps in, near the eye, till the views' requests come back.
 *
 * Meanwhile, each image (`warmHeldFiles`), its placements ask their geometry as a warming actor
 * does (`hlodWarm.ts`), seen and bounded as it is: only those whose world box the drawn view's
 * frustum meets (`hlodWarmView.ts`) — a held file is wished, so it lies within its main grid's
 * loading range —, a primitive once, through its nearest placement — every placement of a
 * primitive reads the same records, so the same streaming pages —: the pages of its first
 * `PREFETCH_BUNDLES` bundles past its root cover (`hlodWarmBundles.ts`, `rootCover.ts`), the
 * coarsest levels first, ahead of the views' requests, for `HlodWarmup.frames` updates of the
 * streaming (`../../geometry/residency/pageRequests.ts`, `prefetch`), asked again once that ask is
 * spent while it stays held. The asks running hold `PREFETCH_BUNDLES` bundles at most, what one
 * warming actor asks: the primitives ask in turn — those asked longest ago first, never before
 * any, then the nearest (`before`) —, for the room the asks running leave, none while the first
 * in turn does not fit it, so each asks in the end. Nothing waits on it: the cell swaps in as its
 * load allows (`../../geometry/dag/worlds/worldFollow.ts`). Off with the warm-up's geometry
 * (`hlodWarmup`, `hlodWarmupGeometry`, of no frame), or for a cut that packs no world DAG: what
 * the runtime's held files ask let go.
 *
 * Cost, while a file is held: per image, a walk of the asks running, a box test per placement held
 * whose primitive is not asking, and, when the first in turn fits, a sort of the primitives seen
 * and one page list asked; at a still view, where no file is held, none.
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
type Warm = { readonly ranks: readonly number[]; readonly bundles: number }
/** A primitive seen this image: what it asks, its nearest placement held, how far that one lies,
 *  and the ask it last asked in, -1 for none. */
type Seen = { warm: Warm; w: number; distance: number; turn: number }
/** A runtime's held files' warm-up: its drawn view; the primitives seen this image, and the first
 *  of them in turn (`head`); each primitive whose ask runs, with that ask — spent once its `left`
 *  is 0, let go then —; how many asks it made, and the ask each primitive last asked in. */
type Held = {
  view: ViewPixels
  seen: Map<Pages, Seen>
  head: Seen | undefined
  asking: Map<Pages, { readonly left: number }>
  asks: number
  turns: WeakMap<Pages, number>
}

/** Per primitive's pages, what a held placement of it asks (`warmOf`). */
const warms = new WeakMap<Pages, Warm>()
/** Per runtime, its held files' warm-up. */
const helds = new WeakMap<WebgpuPagesRuntime, Held>()

/** What a held placement of the primitive of `pages` asks: the ranks of its first bundles past its
 *  root cover — the bundles holding a root (`rootBundles`) —, the coarsest levels first, and how
 *  many bundles they lie in (`firstBundles`). */
function makeWarm(pages: Pages): Warm {
  const covered = rootBundles(pages)
  const past = pages.flatMap((page, rank) =>
    page.streamUrl === undefined || covered.has(page.streamUrl) ? [] : [rank],
  )
  past.sort((a, b) => (pages[b].level ?? 0) - (pages[a].level ?? 0))
  return firstBundles(past, (rank) => pages[rank].streamUrl)
}

/** What a held placement of the primitive of `pages` asks (`makeWarm`), made once per pages. */
const warmOf = (pages: Pages) => entryOf(warms, pages, makeWarm)

/** A runtime's held files' warm-up: nothing seen, nothing asked. */
const makeHeld = (rt: WebgpuPagesRuntime): Held => ({
  view: createViewPixels(rt),
  seen: new Map(),
  head: undefined,
  asking: new Map(),
  asks: 0,
  turns: new WeakMap(),
})

/** Below 0 when primitive `a` asks before `b`: the one asked longest ago first — never, before
 *  any —, then the nearer. */
const before = (a: Seen, b: Seen) => a.turn - b.turn || a.distance - b.distance
const inTurn = ([, a]: [Pages, Seen], [, b]: [Pages, Seen]) => before(a, b)

/** The bundles `held`'s asks running hold, those spent let go: their primitives ask again. */
function outstanding({ asking }: Held) {
  let bundles = 0
  if (!asking.size) return bundles
  for (const [own, ask] of asking) {
    if (ask.left > 0) bundles += warmOf(own).bundles
    else asking.delete(own)
  }
  return bundles
}

/** Into `held.seen`, the primitives of `world`'s placements held that ask now — no ask of theirs
 *  running, pages past their root cover to ask — whose world box the drawn view sees, each at its
 *  nearest such placement; the first of them in turn into `held.head` (`before`). */
function seeHeld(rt: WebgpuPagesRuntime, world: Pick<WorldCells, 'heldPlacements'>, held: Held) {
  const roots = rt.layout.selectionRoots,
    { view, seen, asking, turns } = held
  let looked = false
  world.heldPlacements((w) => {
    const root = roots[w]
    if (root?.packedBase === undefined || asking.has(root.pages)) return
    const box = rootWorldBox(root)
    if (!box) return
    const warm = warmOf(root.pages)
    if (!warm.ranks.length) return
    if (!looked) view.seeView()
    looked = true
    if (!(view.pixelsOf(box) > 0)) return
    const distance = view.distanceTo(box),
      known = seen.get(root.pages)
    if (known && !(distance < known.distance)) return
    const entry = known ?? { warm, w, distance, turn: turns.get(root.pages) ?? -1 }
    entry.w = w
    entry.distance = distance
    seen.set(root.pages, entry)
    if (!held.head || before(entry, held.head) < 0) held.head = entry
  })
}

/** The primitives `held` saw ask their pages in turn, through the placement each was seen at, as
 *  many as fit the `room` the asks running leave, in one ask of `frames` updates — none while the
 *  first in turn does not fit, the others waiting for it. */
function askInTurn(rt: WebgpuPagesRuntime, held: Held, frames: number, room: number) {
  const { seen, head, asking, turns } = held
  if (!head || head.warm.bundles > room) return
  const roots = rt.layout.selectionRoots,
    pages: number[] = [],
    asked: Pages[] = []
  let bundles = 0
  for (const [own, { warm, w }] of [...seen].sort(inTurn)) {
    if (bundles + warm.bundles > room) continue
    bundles += warm.bundles
    const base = roots[w].packedBase!
    for (const rank of warm.ranks) pages.push(base + rank)
    asked.push(own)
  }
  const ask = rt.services.residency.prefetch(pages, frames),
    turn = held.asks++
  for (const own of asked) {
    asking.set(own, ask)
    turns.set(own, turn)
  }
}

/** The placements of `rt`'s cut held under an actor (`WorldCells.heldPlacements`) that the drawn
 *  view sees ask their geometry in turn, `PREFETCH_BUNDLES` bundles running at most; none while
 *  the warm-up asks no geometry, or for a cut that packs no world DAG — what they asked let go. */
export function warmHeldFiles(rt: WebgpuPagesRuntime) {
  const world = rt.run.gpuSelection?.world
  if (!world) return void helds.delete(rt)
  const { enabled, frames, geometry } = settingsOf(rt)
  if (!enabled || frames === 0 || !geometry) return void helds.delete(rt)
  const held = entryOf(helds, rt, makeHeld)
  const room = PREFETCH_BUNDLES - outstanding(held)
  if (room <= 0) return
  seeHeld(rt, world, held)
  askInTurn(rt, held, frames, room)
  // What the image saw let go.
  held.head = undefined
  if (held.seen.size) held.seen.clear()
}
