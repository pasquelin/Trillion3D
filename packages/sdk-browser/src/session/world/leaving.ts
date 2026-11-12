/**
 * WHAT A CHANGE SET TOOK AWAY WHILE IT BROUGHT OTHERS — meshes and loaded models alike: each drawn
 * as it was until everything that set brought draws, then let go in the write that shows them
 * (`contents.ts`, `handOver`), what came held hidden meanwhile — never drawn beside what it
 * replaces —, as the GPU scene applies the removals and the adds queued between two frames
 * together, before the frame that draws them (`FScene::Update`, its `PrimitiveUpdates`). A page that
 * replaces a mesh by its rebuilt copy, or a model by its reload, in one frame never shows an image
 * with neither, nor one with both: the copy's resource is cut off the frame and joins the session
 * over the frames that follow (`joinNextFrame.test.ts`) — a model's join, the pages that cover it
 * loaded before its roots join the cut —, what it replaces drawn meanwhile. Once all it brought
 * draws, the set warms them as a world partition warms an HLOD before it shows it
 * (`HLODRuntimeSubsystem::PrepareToWarmup`): `WARMUP_FRAMES` frames at most, their missing pages
 * asked meanwhile, then swapped — at once where every page of theirs is resident, else drawn coarse
 * first and refined as their pages land, never held longer for a page the pool may never hold. A
 * set waits `LIVE_MS` at most in all, on its frames' clock, as a hand-over waits
 * (`residentWait.ts`): what neither lands nor fails — a join that never ends — never holds the
 * view; what fails lands refused, nothing to draw, as a load that fails completes empty. A set that
 * only takes away lets go at once; a node it brought that leaves before it draws hands its wait on
 * to the set that took it away, if that one brought others. A node brought back while it leaves
 * stays, drawn as it was, awaited by none.
 */
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Walks } from './models/modelArrivalCode.ts'
import { LIVE_MS } from './residentWait.ts'

/** How far a node a change set brought draws: not at all yet — its join or its seat to come
 *  (`'coming'`) —, from rows the session draws with the pages that cover it at least (`'drawn'`),
 *  or whole — every page of it resident —, or never — refused, nothing to draw (`'whole'`). */
export type Arrival = 'coming' | 'drawn' | 'whole'

/** Each arrival's rank: a set draws as far as the least of what it brought. */
const RANK: Readonly<Record<Arrival, number>> = { coming: 0, drawn: 1, whole: 2 }

/** The frames a set whose brought nodes all draw waits on their pages at most before it lets go of
 *  what it took away, as Unreal warms an HLOD before it shows it (`wp.Runtime.HLOD.WarmupNumFrames`,
 *  5): the swap comes in the frame after. */
const WARMUP_FRAMES = 5

/** The nodes one change set took away, `leavers`, drawn until those it brought, `awaited`, draw
 *  whole, or drew `WARMUP_FRAMES` frames — `warmed` counts them —, or the set waited `LIVE_MS` —
 *  `waited`, on its frames' clock —; `walks`, where the answer of each awaited node stands. */
type Leaving = {
  leavers: Set<Object3D>
  awaited: Set<Object3D>
  warmed: number
  waited: number
  walks: Walks
}

/** The change sets whose nodes leave once those they brought draw. */
export type Leavings = Leaving[]

/**
 * A change set took `removed` away and brought `added`, `added` owned by the set it makes: returns
 * the nodes let go now — every one when it brought none, else those `drawn` says are not drawn —,
 * the others drawn until `added` draw. A node `added` that was leaving stays as it is drawn,
 * awaited by none, and a node `removed` that a set before waited for waits no more: what that set
 * took away waits for `added` too (`handOn`), or goes now when none came.
 */
export function leave(
  leavings: Leavings,
  removed: ReadonlySet<Object3D>,
  added: Set<Object3D>,
  drawn: (node: Object3D) => boolean,
) {
  const now: Object3D[] = []
  for (const node of added)
    for (const { leavers } of leavings) if (leavers.delete(node)) added.delete(node)
  const list: Leaving = {
    leavers: new Set(),
    awaited: added,
    warmed: 0,
    waited: 0,
    walks: new Map(),
  }
  for (const node of removed) {
    // A set handed on in this call holds no leaver any more: nothing of it is left to hand on.
    for (const before of leavings)
      if (before.awaited.delete(node) && added.size && before.leavers.size)
        handOn(before, list, removed)
    if (added.size && drawn(node)) list.leavers.add(node)
    else now.push(node)
  }
  if (list.leavers.size) leavings.push(list)
  return now.concat(settle(leavings, () => 'coming'))
}

/**
 * `before`, which awaited a node the set of `list` took away, waits with `list` from now on: what
 * it took away, with the rest it brought — each one's walk kept — but those the set takes away
 * (`taken`), awaited by none, let go with it; and its wait so far, the longer kept — a set rebuilt
 * every frame is bounded still. Its warm-up is not kept: what `list` brought warms its own frames,
 * as Unreal keeps a warm-up per HLOD object, one new to it warmed from the start
 * (`UWorldPartitionHLODRuntimeSubsystem::AddHLODObjectToWarmup`, `WarmupLastRequestedFrame`).
 */
function handOn(before: Leaving, list: Leaving, taken: ReadonlySet<Object3D>) {
  for (const leaver of before.leavers) list.leavers.add(leaver)
  for (const other of before.awaited) {
    if (taken.has(other)) continue
    list.awaited.add(other)
    const walk = before.walks.get(other)
    if (walk) list.walks.set(other, walk)
  }
  list.waited = Math.max(list.waited, before.waited)
  before.leavers.clear()
}

/**
 * The nodes let go now: those of each set whose brought nodes all draw whole (`arrival`, asked with
 * the set's `walks`), or all drew for `WARMUP_FRAMES` frames before this one, or that waited
 * `LIVE_MS` — a frame counted, and `dt` of its frames' clock, where this call is one. Each node a
 * set awaits is asked, not the first alone: each one's pages are asked meanwhile
 * (`ModelJoins.arrival`). The sets let go leave `leavings`.
 */
export function settle(
  leavings: Leavings,
  arrival: (node: Object3D, walks: Walks) => Arrival,
  dt?: number,
) {
  const gone: Object3D[] = []
  let kept = 0
  for (const list of leavings) {
    let least = RANK.whole
    for (const node of list.awaited) least = Math.min(least, RANK[arrival(node, list.walks)])
    if (dt !== undefined) {
      list.waited += dt
      if (least === RANK.drawn) list.warmed++
    }
    const held = least < RANK.whole && list.warmed <= WARMUP_FRAMES && list.waited < LIVE_MS
    if (list.leavers.size && held) leavings[kept++] = list
    else for (const node of list.leavers) gone.push(node)
  }
  leavings.length = kept
  return gone
}

/** Whether `node` is drawn until what its set brought draws (`leavers`), or held hidden until it
 *  draws itself (`awaited`). A walk that makes no closure: a hand-over asks it of each copy held
 *  hidden at every frame a set waits (`holdCopies`). */
export function waits(leavings: Leavings, node: Object3D, side: 'leavers' | 'awaited') {
  for (let k = 0; k < leavings.length; k++) if (leavings[k]![side].has(node)) return true
  return false
}
