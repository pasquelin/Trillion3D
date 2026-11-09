/**
 * THE ROWS A NODE OF A PLACED MODEL PLACES. Every row a placement of a compiled model draws hangs
 * from a node of the graph its placements share, its anchor (`rowAnchor`): a mesh of the model's
 * own hangs its row from itself (`ModelMeshSource`, `rows.sources`), a partition's cell from the
 * core node it hangs its node under (`PartitionCells.parentOf`) — the graph's root for a node at
 * the top of the file and for an HLOD actor's row. A node of the placement — the model, or one
 * `getObjectByName` or `bone` gives — places the rows whose anchor lies in the subtree of the graph
 * node it stands for (`subtreeOf`), each placement its own rows: what a ray's `objects` and `skip`
 * name of it (`nodeRows`, `placedTargets.ts`), and what it hides with its subtree once hidden
 * (`placementHides`), as Unreal's `SetVisibility(false, true)` hides a component and its children.
 *
 * Visibility is read on the placement's own nodes, never on the graph, which keeps its file's
 * (`writeModelNode`): a node hidden in one placement leaves the others drawn, a node its file hides
 * and a page shows is drawn in that placement alone. The world DAG's stand-ins draw the placement
 * whole: a node inside it hides none of them, as an HLOD proxy keeps what its build merged.
 */
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { PlacementOf } from '../../../placement/rows/rows.ts'
import { rowCell } from '../../../geometry/partition/rowCells.ts'
import { graphNodeOf } from './modelNodes.ts'
import { modelPartitions, placedNodes, type LoadedModel, type ModelRecord } from './loadedModel.ts'

/** No graph node hidden: what a placement hides while every node it reads is shown. */
const NONE: ReadonlySet<Object3D> = new Set<Object3D>()

/** The graph objects under `graph`, itself included — its nodes and the parts their meshes
 *  draw —, added to `into`. O(subtree). */
function subtreeOf(graph: Object3D, into = new Set<Object3D>()) {
  graph.traverse((node) => void into.add(node))
  return into
}

/** @internal The graph node row `at` of `model`'s placement hangs from: its mesh for a mesh of
 *  the model's own, the core node a cell hangs it under, none for a row no cell of it holds now.
 *  O(1) a partition of the model (one at most). */
export function rowAnchor(model: LoadedModel, at: PlacementOf): Object3D | undefined {
  const cell = rowCell(at.rows, at.index)
  if (!cell) return at.rows.sources?.[at.index] ?? undefined
  for (const cells of modelPartitions(model)) {
    const parent = cells.parentOf(cell, at.index)
    if (parent) return parent
  }
  return undefined
}

/** The loaded model `node` lies inside, the nearest above it; none for a node of none. O(depth). */
export function modelAbove(node: Object3D): LoadedModel | undefined {
  for (let up = node.parent; up; up = up.parent)
    if ((up as LoadedModel).isLoadedModel === true) return up as LoadedModel
  return undefined
}

/**
 * Whether a row of `model`'s placement — one its rank draws (`rowPlacement`) — lies under `node`:
 * a node of the model's file it holds (`getObjectByName`, `bone`), the rows its subtree places.
 * None for a node standing for no graph node: one a page added, a light its file carried. The test
 * costs `rowAnchor`, the subtree read once at its first call (`subtreeOf`).
 */
export function nodeRows(model: LoadedModel, node: Object3D) {
  const graph = graphNodeOf(node)
  if (!graph) return undefined
  let under: ReadonlySet<Object3D> | undefined
  return (at: PlacementOf) => {
    const anchor = rowAnchor(model, at)
    return anchor !== undefined && (under ??= subtreeOf(graph)).has(anchor)
  }
}

/** The graph objects under `root` hidden, `shown` telling whether each node is — the subtree of
 *  one that is not (`subtreeOf`) —; `NONE` for none. One walk of the graph, each object once. */
function hiddenUnder(root: Object3D, shown: (node: Object3D) => boolean) {
  let hidden: Set<Object3D> | undefined
  for (const stack = [root]; stack.length;) {
    const node = stack.pop()!
    if (!shown(node)) subtreeOf(node, (hidden ??= new Set()))
    else for (const child of node.children) stack.push(child)
  }
  return hidden ?? NONE
}

/** What each record's file hides, read once: its graph's visibility is its file's alone. */
const fileHidden = new WeakMap<ModelRecord, ReadonlySet<Object3D>>()

/** The graph objects `record`'s file hides (`TableNode.visible`): one walk, once a record. */
function fileHides(record: ModelRecord) {
  let hidden = fileHidden.get(record)
  if (!hidden) fileHidden.set(record, (hidden = hiddenUnder(record.scene.source, (n) => n.visible)))
  return hidden
}

/** What a placement read last: each node's visibility then, and what they hid. */
type Read = { seen: Map<Object3D, boolean>; hides: ReadonlySet<Object3D> }
const reads = new WeakMap<LoadedModel, Read>()

/** Whether a node of `looked` was built or shown or hidden since `seen` was read. */
function seenMoved(seen: ReadonlyMap<Object3D, boolean>, looked: ReadonlyMap<Object3D, Object3D>) {
  if (seen.size !== looked.size) return true
  for (const node of looked.values()) if (seen.get(node) !== node.visible) return true
  return false
}

/**
 * The graph objects `model`'s placement hides: each under a graph node whose node in this placement
 * (`placedNodes`) is hidden, or which its file hides and no node of the placement shows. Its rows
 * whose anchor is one of them are parked (`models.ts`, `PartitionCells.show`). The same set while
 * none of its nodes changed, and its file's while none differs from it. Cost: O(nodes it built) at
 * each call; once one was built, shown or hidden since, one walk of the graph (O(graph)) — of the
 * file's once a record while none differs from it.
 */
export function placementHides(model: LoadedModel): ReadonlySet<Object3D> {
  const looked = placedNodes(model),
    read = reads.get(model)
  if (read && !seenMoved(read.seen, looked)) return read.hides
  const seen = new Map<Object3D, boolean>()
  let own = false
  for (const [graph, node] of looked) {
    seen.set(node, node.visible)
    own ||= node.visible !== graph.visible
  }
  const hides = own
    ? hiddenUnder(model.record.scene.source, (graph) => looked.get(graph)?.visible ?? graph.visible)
    : fileHides(model.record)
  reads.set(model, { seen, hides })
  return hides
}
