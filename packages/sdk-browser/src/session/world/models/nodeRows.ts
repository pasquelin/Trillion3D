/**
 * THE ROWS A NODE OF A PLACED MODEL PLACES. Every row a placement of a compiled model draws hangs
 * from a node of the graph its placements share, its anchor (`rowAnchor`): a mesh of the model's
 * own hangs its row from itself (`ModelMeshSource`, `rows.sources`), a partition's cell or HLOD
 * actor from the core node it hangs its node under (`PartitionCells.parentOf`) — the graph's root
 * for a node at the top of the file and for a still object's actor row —, a copy of a model's
 * instances from the node its model's one cell hangs it under (`modelInstanceCell.ts`, the copies'
 * family). A node of the placement — the model, or one `getObjectByName` or `bone` gives — places
 * the rows whose anchor lies in the subtree of the graph node it stands for (`subtreeOf`), each
 * placement its own rows: what a ray's `objects` and `skip` name of it (`nodeRows`,
 * `placedTargets.ts`), and what it hides with its subtree once hidden (`placementHides`), as
 * Unreal's `SetVisibility(false, true)` hides a component and its children.
 *
 * Visibility is read on the placement's own nodes, never on the graph, which keeps its file's
 * (`writeModelNode`): a node hidden in one placement leaves the others drawn, a node its file hides
 * and a page shows is drawn in that placement alone. The world DAG's stand-ins draw the placement
 * whole: a node inside it hides none of them, as an HLOD proxy keeps what its build merged — but an
 * object that moves, which stands in its actors as itself, under its node, hidden with it.
 */
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { isLoadedModel } from '../../../../../sdk-core/src/world/object/instances.ts'
import type { PlacementOf } from '../../../placement/rows/rows.ts'
import type { RowsUnder } from '../../../api/query/types.ts'
import { rowCell } from '../../../geometry/partition/rowCells.ts'
import { graphNodeOf, shownRevision } from './modelNodes.ts'
import { modelPartitions, placedNodes, type LoadedModel, type ModelRecord } from './loadedModel.ts'
import { rowMesh } from './placedRows.ts'
import { families } from '../../host/families.ts'

/** No graph node hidden: what a placement hides while every node it reads is shown. */
const NONE: ReadonlySet<Object3D> = new Set<Object3D>()

/** The graph objects under `graph`, itself included — its nodes and the parts their meshes
 *  draw —, added to `into`. O(subtree). */
function subtreeOf(graph: Object3D, into = new Set<Object3D>()) {
  graph.traverse((node) => void into.add(node))
  return into
}

/** @internal The graph node row `at` of `model`'s placement hangs from: its mesh for a mesh of
 *  the model's own, the core node a cell hangs it under — for a model's instances, the one their
 *  model's one cell hangs it under in every copy (`copiedAnchor`) —, none for a row no cell of it
 *  holds now. O(1) a partition of the model (one at most). */
export function rowAnchor(model: LoadedModel, at: PlacementOf): Object3D | undefined {
  const cell = rowCell(at.rows, at.index)
  // The file's mesh its row draws, whatever object of it its placement draws (`rowMesh`).
  if (!cell) return rowMesh(at.rows.sources?.[at.index]) ?? undefined
  for (const cells of modelPartitions(model)) {
    const parent = cells.parentOf(cell, at.index)
    if (parent) return parent
  }
  return families.modelCopies.get()?.copiedAnchor(model, cell)
}

/** The loaded model `node` lies inside, the nearest above it; none for a node of none: the one walk
 *  up to a model (`isLoadedModel`). O(depth). */
export function modelAbove(node: Object3D): LoadedModel | undefined {
  for (let up = node.parent; up; up = up.parent) if (isLoadedModel<LoadedModel>(up)) return up
  return undefined
}

/**
 * The rows of `model`'s placement — those its rank draws (`rowPlacement`) — under `node`, a node of
 * the model's file it holds (`getObjectByName`, `bone`): those its graph node's subtree places,
 * each row's anchor `rowAnchor` (`RowsUnder`). None for a node standing for no graph node: one a
 * page added, a light its file carried.
 */
export function nodeRows(model: LoadedModel, node: Object3D): RowsUnder | undefined {
  const graph = graphNodeOf(node)
  return graph && { node: graph, anchor: (at: PlacementOf) => rowAnchor(model, at) }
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

/** What a placement read last: the revision of its nodes' visibility then, and what they hid. */
type Read = { revision: number; hides: ReadonlySet<Object3D> }
const reads = new WeakMap<LoadedModel, Read>()

/** Whether `a` and `b` hold the same objects. O(size). */
const sameSet = (a: ReadonlySet<Object3D>, b: ReadonlySet<Object3D>) => {
  if (a.size !== b.size) return false
  for (const object of a) if (!b.has(object)) return false
  return true
}

/**
 * The graph objects `model`'s placement hides: each under a graph node whose node in this placement
 * (`placedNodes`) is hidden, or which its file hides and no node of the placement shows. Its rows
 * whose anchor is one of them are parked (`models.ts`, `PartitionCells.show`). The same set while
 * none of its nodes was shown or hidden (`shownRevision`) — a node built takes its graph node's
 * visibility, and hides nothing more —, and while what they hide is the same; its file's while none
 * differs from it. Cost: O(1) at each call; once a node was shown or hidden since, O(nodes it
 * built) and one walk of the graph (O(graph)) — of the file's once a record while none differs
 * from it.
 */
export function placementHides(model: LoadedModel): ReadonlySet<Object3D> {
  const revision = shownRevision(model),
    read = reads.get(model)
  if (read?.revision === revision) return read.hides
  const looked = placedNodes(model)
  let own = false
  for (const [graph, node] of looked) if ((own = node.visible !== graph.visible)) break
  const hides = own
    ? hiddenUnder(model.record.scene.source, (graph) => looked.get(graph)?.visible ?? graph.visible)
    : fileHides(model.record)
  // The same objects keep the set held: its readers write no row again for it (`follow.ts`).
  if (!read) {
    reads.set(model, { revision, hides })
    return hides
  }
  read.revision = revision
  if (!sameSet(read.hides, hides)) read.hides = hides
  return read.hides
}
