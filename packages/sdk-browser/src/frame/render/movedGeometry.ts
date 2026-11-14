import { MOVE_PROMOTED } from '../../placement/update.ts'
import {
  BOX_VALUES,
  boxEmpty,
  boxIsEmpty,
  boxTransform,
  boxGrow,
  boxUnion,
} from '../../../../math/src/geometry/box.ts'
import { boxUnionBatch } from '../../../../math/src/batch/batch.ts'

import { entryOf } from '../../../../math/src/sequence/counts.ts'
import { extendSpan } from '../../../../math/src/sequence/span.ts'
import { holdReach } from '../../deformation/halfFloat.ts'
import { markRootEntries } from './movedRoot.ts'
import type { ClusterRoot, MovedBox, PageRec } from '../../geometry/selection/types.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { rootWorldBox } from '../../geometry/selection/rootWorld.ts'

/**
 * Geometry that moves in place — rewritten vertices, a GPU deformation —, declared as a node's
 * move (`movedBatch.ts`): one world box to the shadow scheduler, its pages whole on
 * the first move of what it holds.
 */

const moved = new Float64Array(BOX_VALUES),
  movedMin = moved.subarray(0, 3),
  movedMax = moved.subarray(3, 6)

/** Root `rank` moved: whether it was its first move, the static shadow layer's to leave it out. */
const promote = (rt: WebgpuPagesRuntime, rank: number) =>
  rt.lights.mobility.move(rank, rt.layout.selectionRoots[rank].world.elements, true) ===
  MOVE_PROMOTED
/** `moved` declared to the shadow scheduler: a first move stales its pages whole. */
function declare(rt: WebgpuPagesRuntime, promoted: boolean) {
  if (boxIsEmpty(moved, 0)) return
  rt.lights.changes.worldChanged(movedMin, movedMax, !promoted)
}

/** Whether `own` is the box `boxes` holds from `b`. */
function holds(own: MovedBox, boxes: Float64Array, b: number) {
  for (let a = 0; a < 3; a++)
    if (own.min[a] !== boxes[b + a] || own.max[a] !== boxes[b + 3 + a]) return false
  return true
}

/** The union of a page list's own boxes (`PageRec.moved`), by its first record — the records its
 *  placements share —, written with the boxes: what a root's bound reads in one look, never its
 *  pages (`rootLocalBound`). */
const movedUnions = new WeakMap<PageRec, Float64Array>()

/** The union of the boxes `pages` hold (`takeBoxes`), none while they hold none. */
export const movedPagesBox = (pages: readonly PageRec[]) =>
  pages.length ? movedUnions.get(pages[0]) : undefined

/** The local box every row of `root` lies in, into `out` (six bounds): its local box united with
 *  its pages' own (`movedPagesBox`), grown by its reach. False for a root with no local box: its
 *  rows may lie anywhere. The bound its screen rectangle (`../../post/effects/rootsRect.ts`) reads. */
export function rootLocalBound(out: Float64Array, root: ClusterRoot<PageRec>) {
  const local = root.localBox
  if (!local || !(local[3] >= local[0])) return false
  out.set(local)
  const box = movedPagesBox(root.pages)
  if (box) boxUnion(out, 0, box[0], box[1], box[2], box[3], box[4], box[5])
  boxGrow(out, 0, out, 0, root.reach ?? 0)
  return true
}

const span = { from: 0, to: -1 }
/** A page list's union, made at its first boxes (`takeBoxes`). */
const newUnion = () => new Float64Array(BOX_VALUES)
/** Root `root` takes its pages' boxes of `boxes` (`BOX_VALUES` a page, page `k` its `k`-th), and
 *  widens `span` to the pages whose box moved; their union is kept (`movedPagesBox`). A record its
 *  placements share takes its box once — every placement's rows then follow the span. */
function takeBoxes(root: ClusterRoot<PageRec>, boxes: Float64Array) {
  const first = root.pages[0]
  if (!first) return
  const union = entryOf(movedUnions, first, newUnion)
  boxEmpty(union, 0)
  for (let k = 0, b = 0; k < root.pages.length; k++, b += BOX_VALUES) {
    const rec = root.pages[k]
    boxUnion(
      union,
      0,
      boxes[b],
      boxes[b + 1],
      boxes[b + 2],
      boxes[b + 3],
      boxes[b + 4],
      boxes[b + 5],
    )
    if (rec.moved && holds(rec.moved, boxes, b)) continue
    const own = (rec.moved ??= { min: [0, 0, 0], max: [0, 0, 0] })
    for (let a = 0; a < 3; a++) {
      own.min[a] = boxes[b + a]
      own.max[a] = boxes[b + 3 + a]
    }
    extendSpan(span, k)
  }
}

/** Root `rank`'s vertices moved: its pages `from` to `to` lie in other boxes, and its vertices lie
 *  up to `reach` from where its pages are bounded, which every cut — the GPU's by its mark — grows
 *  those rest bounds by, as a deformation's. Only the transparent entries whose bounds changed
 *  travel again: without boxes (`boxed` false), each page grows by the reach, and a new one moves
 *  them all. */
function holdMotion(
  rt: WebgpuPagesRuntime,
  rank: number,
  reach: number,
  from: number,
  to: number,
  boxed: boolean,
) {
  const root = rt.layout.selectionRoots[rank]
  if (holdReach(rt, rank, reach) && !boxed) {
    from = 0
    to = root.pages.length - 1
  }
  markRootEntries(rt, root, from, to)
}

const local = new Float64Array(BOX_VALUES)
/** What a session holds of each attributes rewritten: the ranks of the roots drawing them, found by
 *  a pass over the first `length` roots — a root's pages and their attributes are written once,
 *  when the root is made, and `roots` grows (`adoptGrownCut`), so only the roots since are read,
 *  unless its ranks name other roots (`index`, the roots' index revision, which a compaction of the
 *  ranks moves): all of them then —, and the last rewrite's `reach` and page `boxes`, which roots
 *  joining later take (`replayRewrites`). */
type Rewritten = {
  length: number
  index: number
  ranks: number[]
  reach: number
  boxes?: Float64Array
}
const rootsRewritten = new WeakMap<readonly object[], WeakMap<object, Rewritten>>()

/** What the session of `rt` holds of `attributes` rewritten, made at their first rewrite. */
function rewrittenOf(rt: WebgpuPagesRuntime, attributes: object) {
  const roots = rt.layout.selectionRoots
  let rewritten = rootsRewritten.get(roots)
  if (!rewritten) rootsRewritten.set(roots, (rewritten = new WeakMap()))
  let held = rewritten.get(attributes)
  if (!held) rewritten.set(attributes, (held = { length: 0, index: -1, ranks: [], reach: 0 }))
  return held
}

/** The ranks of the roots of `rt` drawing what `held` names, increasing. */
function rootsDrawing(rt: WebgpuPagesRuntime, attributes: object, held: Rewritten) {
  const roots = rt.layout.selectionRoots,
    { revision } = rt.layout.rootIndex
  if (held.index !== revision) {
    held.index = revision
    held.length = held.ranks.length = 0
  }
  for (; held.length < roots.length; held.length++)
    if (roots[held.length].pages[0]?.attributes === attributes) held.ranks.push(held.length)
  return held.ranks
}

/** A dynamic geometry's rewrite, its moved vertices within `box`, `reach` from where its pages are
 *  bounded and each page's within its box of `boxes` (when given), declared as a node's move: each
 *  root drawing `attributes` moves and holds them, and the world box of `box` stales its shadow
 *  pages. An empty `box` moved nothing: a new session's roots hear the reach and boxes alone. */
export function noteRewritten(
  rt: WebgpuPagesRuntime,
  attributes: object,
  box: Float64Array,
  reach: number,
  boxes?: Float64Array,
) {
  const roots = rt.layout.selectionRoots,
    held = rewrittenOf(rt, attributes),
    drawing = rootsDrawing(rt, attributes, held),
    still = boxIsEmpty(box, 0)
  // Kept for the roots that join later (`replayRewrites`): `boxes` is the host's own list, which
  // each rewrite measures again in place.
  held.reach = reach
  held.boxes = boxes
  let promoted = false
  span.from = Infinity
  span.to = -1
  boxEmpty(moved, 0)
  // The placements of a primitive share its page list (`rootsOf`,
  // `../../geometry/selection/collect.ts`): roots in a row on one list take its boxes once.
  let taken: readonly PageRec[] | undefined
  for (const rank of drawing) {
    const root = roots[rank]
    if (boxes && root.pages !== taken) {
      takeBoxes(root, boxes)
      taken = root.pages
    }
    if (still) continue
    promoted = promote(rt, rank) || promoted
    boxTransform(local, 0, box, 0, root.world.elements)
    boxUnionBatch(moved, local, 1)
  }
  // Every root holds the span of the whole batch: it is known once the pass is done.
  const from = boxes ? span.from : 0,
    to = boxes ? span.to : -1
  for (const rank of drawing) holdMotion(rt, rank, reach, from, to, !!boxes)
  declare(rt, promoted)
}

const STILL = new Float64Array(BOX_VALUES)
boxEmpty(STILL, 0)

/** The roots `added`, which joined the session (`adoptGrownCut`), hold the last rewrite of the
 *  vertices they draw — its reach and its pages' boxes — as the roots there before them: they were
 *  bounded where those vertices rested when they were cut, and a rewrite the session heard before
 *  they joined found no root of theirs. A rewrite moved nothing anew: no shadow is staled. */
export function replayRewrites(rt: WebgpuPagesRuntime, added: readonly ClusterRoot<PageRec>[]) {
  const rewritten = rootsRewritten.get(rt.layout.selectionRoots)
  if (!rewritten) return
  const told = new Set<object>()
  for (const root of added) {
    const attributes = root.pages[0]?.attributes
    const held = attributes && !told.has(attributes) && rewritten.get(attributes)
    if (!held) continue
    told.add(attributes)
    noteRewritten(rt, attributes, STILL, held.reach, held.boxes)
  }
}

/** Roots `ranks`, the placements of one record set, hold those pages' boxes of `boxes`
 *  (`BOX_VALUES` a page, page `k` its `k`-th, local): the rows of the pages whose box moved travel
 *  again, every placement's, as a rewrite's (`noteRewritten`) — where the waves carry a sea's pages
 *  (`../../deformation/wavePages.ts`). */
export function holdPageBoxes(
  rt: WebgpuPagesRuntime,
  ranks: readonly number[],
  boxes: Float64Array,
) {
  const roots = rt.layout.selectionRoots
  span.from = Infinity
  span.to = -1
  takeBoxes(roots[ranks[0]], boxes)
  for (const rank of ranks) markRootEntries(rt, roots[rank], span.from, span.to)
}

/** Roots `ranks`' pages bounded by their own boxes grown by the roots' reach again (`rowBox`):
 *  the boxes `holdPageBoxes` gave them dropped, every row of theirs sent again. */
export function releasePageBoxes(rt: WebgpuPagesRuntime, ranks: readonly number[]) {
  const roots = rt.layout.selectionRoots,
    { pages } = roots[ranks[0]]
  for (const rec of pages) rec.moved = undefined
  if (pages.length) movedUnions.delete(pages[0])
  for (const rank of ranks) markRootEntries(rt, roots[rank], 0, pages.length - 1)
}

/** Root `rank`'s GPU deformation moved: it moves, and its rest world box grown by `reach`
 *  world units — the most it reached this frame or the last — stales its shadow pages. */
export function noteDeformed(rt: WebgpuPagesRuntime, rank: number, reach: number) {
  const box = rootWorldBox(rt.layout.selectionRoots[rank])
  if (!box) return
  boxGrow(moved, 0, box, 0, reach)
  declare(rt, promote(rt, rank))
}
