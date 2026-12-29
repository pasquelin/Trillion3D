import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { copyOffsetSwitches } from '../../../../../sdk-core/src/world/object/offsetSwitches.ts'
import type { LoadedModel } from './loadedModel.ts'
import { posePlacement, poseStands, poseWaits } from './placementPose.ts'
import { sphereFromBoundsBatch } from '../../../../../math/src/batch/culling.ts'
import { emptyWorldBox, hostWorldBounds } from '../../../scene/host/world/bounds.ts'
import { decomposeMatrix4 } from '../../../../../math/src/matrix/matrix4Trs.ts'
import { invertMatrix4 } from '../../../../../math/src/matrix/matrix4Inverse.ts'

/** A node that may carry a mesh's morph weights. */
type Weighted = { morphTargetInfluences?: number[] }

/** The graph node each scene node of a loaded model stands for. */
const sources = new WeakMap<Object3D, Object3D>()
/** The model each scene node of a loaded model was built by (`modelNode`), and how many times a
 *  node a model built was shown or hidden (`shownRevision`). */
const owners = new WeakMap<Object3D, LoadedModel>()
const shownRevisions = new WeakMap<object, number>()

/** A scene node standing for a graph node of a loaded model: shown or hidden, it moves its
 *  model's revision (`shownRevision`), the one a placement's hidden graph is read at. A pose
 *  written while it stood in no world — none heard it (`SceneLink.pose`) — is its placement's own
 *  once it enters one (`writeModelNode`), before the world reads the placement. */
class ModelNode extends Object3D {
  protected override linked(inWorld: boolean) {
    const graph = sources.get(this),
      owner = owners.get(this)
    if (inWorld && graph && owner && !poseStands(owner, this, graph, movedFromFile))
      writeModelNode(this)
  }
  override get visible() {
    return super.visible
  }
  override set visible(value: boolean) {
    const was = super.visible
    super.visible = value
    const owner = owners.get(this)
    if (owner && super.visible !== was)
      shownRevisions.set(owner, (shownRevisions.get(owner) ?? 0) + 1)
  }
}

/** How many times a node `owner` built (`modelNode`) was shown or hidden: what `nodeRows.ts` reads
 *  its hidden graph at. O(1). */
export const shownRevision = (owner: object) => shownRevisions.get(owner) ?? 0

/** The numbers of a pose (`localPose`): a position, a rotation and a scale. */
export const POSE_VALUES = 10
/** Scratch of `modelNode`'s pose. */
const pose = new Float64Array(POSE_VALUES)
/** Scratch of a matrix decomposed (`localPose`), and its position, rotation and scale, views made
 *  once. */
const decomposed = new Float64Array(POSE_VALUES)
const position = decomposed.subarray(0, 3),
  rotation = decomposed.subarray(3, 7),
  scale = decomposed.subarray(7, 10)

/** The pose `graph` stands at in its parent's frame, into `out` from `at` — its position, rotation
 *  and scale (`POSE_VALUES`) —: its fields, or its matrix decomposed where the matrix is its pose;
 *  read, never written (`_matrixElements`). The one read of a graph node's pose: a node built for
 *  it (`modelNode`) and a record's rest (`modelSkeleton.ts`). Written in place, nothing allocated:
 *  neither a list of the ten nor a view of `out`, nor a closure over it. */
export function localPose(graph: Object3D, out: Float64Array, at = 0) {
  if (!graph.matrixAutoUpdate) {
    decomposeMatrix4(graph._matrixElements, position, rotation, scale)
    out.set(decomposed, at)
    return out
  }
  // Its fields' numbers, each copied where it lies: nothing is made per read.
  const { position: p, quaternion: q, scale: s } = graph
  out[at] = p.x
  out[at + 1] = p.y
  out[at + 2] = p.z
  out[at + 3] = q.x
  out[at + 4] = q.y
  out[at + 5] = q.z
  out[at + 6] = q.w
  out[at + 7] = s.x
  out[at + 8] = s.y
  out[at + 9] = s.z
  return out
}

/**
 * One scene node standing for a graph node of a loaded model, `owner`, named and posed as it,
 * without children: a model builds one only for a node a page looks up, and for its ancestors
 * (`LoadedModel.getObjectByName`), so a world of a million nodes holds none it was not asked
 * for. It is its placement's own state of that node — its pose, visibility, flags, switches and
 * morph weights, copied from the file's at its making —, never the graph's, which every placement
 * shares and nothing writes: a move is the placement's pose (`writeModelNode`); shown or hidden,
 * it moves its owner's revision (`shownRevision`).
 */
export function modelNode(graph: Object3D, owner: LoadedModel): Object3D {
  const node = new ModelNode()
  node.name = graph.name
  // A graph node whose matrix is its pose may carry no pose fields: the matrix is read instead.
  const p = localPose(graph, pose)
  node.position.set(p[0], p[1], p[2])
  node.quaternion.set(p[3], p[4], p[5], p[6])
  node.scale.set(p[7], p[8], p[9])
  node.visible = graph.visible
  node.castShadow = graph.castShadow
  node.castsShadowMaps = graph.castsShadowMaps
  node.farField = graph.farField
  copyOffsetSwitches(node, graph)
  // A morphed mesh's weights are the placement's own list: its clips write it, its rows read it
  // (`placedRows.ts`), the file's stay.
  const weights = (graph as Weighted).morphTargetInfluences
  if (weights) (node as Weighted).morphTargetInfluences = weights.slice()
  sources.set(node, graph)
  owners.set(node, owner)
  return node
}

/** Scratch of `movedFromFile`: a file's pose. */
const rest = new Float64Array(POSE_VALUES)

/** Whether `node` stands away from the pose of `graph`, the graph node it stands for: a number of
 *  its pose is not its file's, or its matrix is not composed from them. */
function movedFromFile(node: Object3D, graph: Object3D) {
  if (!node.matrixAutoUpdate) return true
  localPose(graph, rest)
  const p = node.position.elements,
    q = node.quaternion.elements,
    s = node.scale.elements
  for (let k = 0; k < 3; k++) if (p[k] !== rest[k] || s[k] !== rest[7 + k]) return true
  for (let k = 0; k < 4; k++) if (q[k] !== rest[3 + k]) return true
  return false
}

/**
 * A scene node of a loaded model was written — moved, shown, hidden, its flags set —: a pose
 * written away from its file's becomes its placement's own (`posePlacement`), the subtree of its
 * graph node composed at the placement's next read; any other node is left. The graph is never
 * written: it is the file's, every placement's rest. Its visibility, flags and switches stay on the
 * node, which each placement's rows read (`placementHides`, `placedRows.ts`).
 */
export function writeModelNode(node: Object3D) {
  const graph = sources.get(node),
    owner = owners.get(node)
  if (graph && owner) posePlacement(owner, owner.record, node, graph, movedFromFile)
}

/** Whether `node` is a node a loaded model built, a pose of its placement still to compose: written,
 *  or entered at another pose than its rows were last composed at. */
export function pieceWaits(node: Object3D) {
  const owner = owners.get(node)
  return !!owner && poseWaits(owner)
}

/** The graph node the scene node `node` of a loaded model stands for (`modelNode`); none for any
 *  other node. O(1). */
export const graphNodeOf = (node: Object3D): Object3D | undefined => sources.get(node)

/** Each table of a model's nodes by source index, the index of each node (`sourceIndexOf`). */
const indexOfs = new WeakMap<readonly Object3D[], Map<Object3D, number>>()
const sphere = new Float64Array(4),
  undone = new Float64Array(16)

/** The source index of each graph node of `nodes` (by source index, a hole where a partition's
 *  cell places a node in its stead), made once a table. */
export function sourceIndexOf(nodes: readonly Object3D[]) {
  let indexOf = indexOfs.get(nodes)
  if (!indexOf)
    indexOfs.set(
      nodes,
      (indexOf = new Map(nodes.flatMap((node, i): [Object3D, number][] => [[node, i]]))),
    )
  return indexOf
}

/**
 * The subtree of the graph node of source node `index` (`nodes`, by source index, a hole where a
 * partition's cell places a node in its stead): the source indices of the nodes it holds, itself
 * included, the radius of the box they draw in its parent's frame (0 for none), and that box in
 * the node's own frame (each box posed by its world matrix and the node's undone), off its origin where what it
 * draws is — a mast whose origin is at its foot stands over it —, empty for none: what the grass
 * reads of a compiled model's body whose hull the page cannot read
 * (`../../../physics/cooked/cookedBodies.ts`).
 */
export function graphSubtree(nodes: readonly Object3D[], index: number) {
  const indexOf = sourceIndexOf(nodes)
  const indices: number[] = []
  const graph = nodes[index]
  graph.traverse((node) => {
    const at = indexOf.get(node)
    if (at !== undefined) indices.push(at)
  })
  sphereFromBoundsBatch(sphere, hostWorldBounds(graph, emptyWorldBox()), 1)
  // The world matrices brought up to date by the bounds' frame pass; each box posed in the node's
  // frame, never the world box brought back, which a turn off the axes inflates.
  const frame = invertMatrix4(undone, graph.matrixWorld.elements)
  const box = hostWorldBounds(graph, emptyWorldBox(), null, frame)
  return { indices, radius: Math.max(0, sphere[3]), box }
}
