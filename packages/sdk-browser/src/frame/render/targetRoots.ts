/**
 * THE ROOTS A PAGE'S NODES NAME, for a ray's filter or a selection (`RootTarget`): those whose node
 * lies in a node's subtree, read in the scene's own tree (`appendRootsUnder`); and, for a loaded
 * model the page placed, the rows of that placement among those the graph its placements share
 * draws — a model's rows draw that graph, which holds no node of the page's —, a node inside it
 * the rows that placement draws of it (`RootTarget.keeps`). The world names a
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

/** The placements of each loaded model's graph `targets` name, and what each keeps of its rows. */
function placedOf(targets: readonly RootTarget[]) {
  let placed: Map<Object3D, Map<number, Kept>> | undefined
  for (const target of targets) {
    if ('isObject3D' in target) continue
    let placements = (placed ??= new Map()).get(target.graph)
    if (!placements) placed.set(target.graph, (placements = new Map()))
    const kept = placements.get(target.placement)
    if (!target.keeps) placements.set(target.placement, true)
    else if (kept === undefined) placements.set(target.placement, [target.keeps])
    else if (kept !== true) kept.push(target.keeps)
  }
  return placed
}

/** Whether the row `at` is kept: a placement `placements` names draws it (`rowPlacement`, as a
 *  hit names it), kept whole or as one of its tests holds. */
function keptRow(placements: ReadonlyMap<number, Kept>, at: PlacementOf | undefined) {
  const kept = placements.get(rowPlacement(at))
  return kept === true || (!!kept && !!at && kept.some((keeps) => keeps(at)))
}

/** The ranks of the roots of `layout` that `targets` name, written into `out` from `at` on —
 *  O(subtree) each, a loaded model's graph walked once whatever its placements named, those of its
 *  rows that draw one of them kept (`rowPlacement`, as a hit names it), for a node inside it those
 *  it places (`RootTarget.keeps`, one test a row) —; returns where they end. A rank two targets
 *  name is written twice. */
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
  for (const [graph, placements] of placed) {
    const from = at
    at = appendRootsUnder(layout, graph, out, at)
    let kept = from
    for (let i = from; i < at; i++)
      if (keptRow(placements, layout.selectionRoots[out[i]]!.placement)) out[kept++] = out[i]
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
