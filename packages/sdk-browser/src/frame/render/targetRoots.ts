/**
 * THE ROOTS A PAGE'S NODES NAME, for a ray's filter or a selection (`RootTarget`): those whose node
 * lies in a node's subtree, read in the scene's own tree (`appendRootsUnder`); and, for a loaded
 * model the page placed, the rows of that placement among those the graph its placements share
 * draws — a model's rows draw that graph, which holds no node of the page's —, a model's instances
 * the rows of their run of placements (`RootTarget.placements`), a node inside it the rows that
 * placement draws of it (`RootTarget.keeps`). The world names a
 * page's nodes so (`session/world/models/placedTargets.ts`, `EngineContext.placedTargets`): the
 * outline's objects, a view's lists and its owner, a ray's filter are read through here.
 */
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { appendRootsUnder, type RootsOwner } from './movedNode.ts'
import { rowPlacement } from '../../geometry/partition/rowCells.ts'
import type { PlacedTargets, RootTarget } from '../../api/query/types.ts'
import type { PlacementOf } from '../../placement/rows/rows.ts'

/** What a target keeps of a placement's rows: every one, or those one of its tests holds. */
type Kept = true | ((at: PlacementOf) => boolean)[]
/** What the targets name of one graph: its placements one by one, and the runs a model's instances
 *  hold — first rank, length, and what is kept of their rows. */
type Named = { placements: Map<number, Kept>; runs: { first: number; count: number; kept: Kept }[] }

/** `kept` with `keeps` added: whole once a target names it whole, the tests otherwise. */
const keeping = (kept: Kept | undefined, keeps: ((at: PlacementOf) => boolean) | undefined) =>
  !keeps || kept === true ? true : kept ? (kept.push(keeps), kept) : [keeps]

/** The placements of each loaded model's graph `targets` name, and what each keeps of its rows. */
function placedOf(targets: readonly RootTarget[]) {
  let placed: Map<Object3D, Named> | undefined
  for (const target of targets) {
    if ('isObject3D' in target) continue
    let named = (placed ??= new Map<Object3D, Named>()).get(target.graph)
    if (!named) placed.set(target.graph, (named = { placements: new Map(), runs: [] }))
    const { placement: first, placements: count = 1, keeps } = target
    const run = count === 1 ? undefined : named.runs.find((held) => held.first === first)
    if (count === 1) named.placements.set(first, keeping(named.placements.get(first), keeps))
    else if (run) run.kept = keeping(run.kept, keeps)
    else named.runs.push({ first, count, kept: keeping(undefined, keeps) })
  }
  return placed
}

/** Whether `kept` keeps the row `at`: whole, or as one of its tests holds. */
const keepsRow = (kept: Kept | undefined, at: PlacementOf | undefined) =>
  kept === true || (!!kept && !!at && kept.some((keeps) => keeps(at)))

/** Whether the row `at` is kept: a placement or a run `named` names draws it (`rowPlacement`, as
 *  a hit names it), kept whole or as one of its tests holds. */
function keptRow({ placements, runs }: Named, at: PlacementOf | undefined) {
  const placement = rowPlacement(at)
  if (keepsRow(placements.get(placement), at)) return true
  for (const { first, count, kept } of runs)
    if (placement >= first && placement < first + count && keepsRow(kept, at)) return true
  return false
}

/** The ranks of the roots of `layout` that `targets` name, written into `out` from `at` on —
 *  O(subtree) each, a loaded model's graph walked once whatever its placements named, those of its
 *  rows that draw one of them kept (`rowPlacement`, as a hit names it), a model's instances by
 *  their run, for a node inside it those it places (`RootTarget.keeps`, one test a row) —; returns
 *  where they end. A rank two targets name is written twice. */
export function appendTargetRoots(
  layout: RootsOwner,
  targets: readonly RootTarget[],
  out: number[],
  at: number,
) {
  for (const target of targets)
    if ('isObject3D' in target) at = appendRootsUnder(layout, target, out, at)
  const placed = placedOf(targets)
  if (!placed) return at
  for (const [graph, named] of placed) {
    const from = at
    at = appendRootsUnder(layout, graph, out, at)
    let kept = from
    for (let i = from; i < at; i++)
      if (keptRow(named, layout.selectionRoots[out[i]]!.placement)) out[kept++] = out[i]
    at = kept
  }
  return at
}

/** The roots the page's `node` names, as the world names it (`placed`, `EngineContext.placedTargets`;
 *  absent, as it is), written into `out` from `at` on; returns where they end: a view's lists and
 *  owner, read node by node. */
export const appendNodeRoots = (
  layout: RootsOwner,
  placed: PlacedTargets | undefined,
  node: Object3D,
  out: number[],
  at: number,
) => appendTargetRoots(layout, placed ? placed.of([node]) : [node], out, at)

/** The revision a selection read through `placed` is kept at: the scene's (`revisions.scene`) and
 *  its shape's (`PlacedTargets.revision`) — both only grow, so their sum moves whenever one does. */
export const placedRevision = (scene: number, placed: PlacedTargets | undefined) =>
  scene + (placed?.revision ?? 0)
