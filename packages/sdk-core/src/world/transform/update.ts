import { copyMatrix4, multiplyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import { composeMatrix4At } from '../../../../math/src/matrix/matrix4Compose.ts'
import {
  NODE_AUTO_UPDATE,
  NODE_LOCAL_CHANGED,
  NODE_TRS_DIRTY,
  NODE_WORLD_NEEDS_UPDATE,
} from './nodeFlags.ts'
import type { TransformTree } from './transformTree.ts'
import { nextStamp, visitSubtree } from './structure.ts'
import { nextInSubtree } from './links.ts'
import { createSlotJournal, noteSlot, slotsNotedSince } from './slotJournal.ts'

/**
 * World-matrix update, batched and without allocation, with the semantics of a scene-graph
 * update: a subtree walk with `force`, and a node update with `updateParents` and `updateChildren`.
 *
 * A plain walk recomposes and remultiplies every node its rule reaches. Here, a reached node is
 * recalculated only if an input has changed since its last calculation: written position, rotation or
 * scale, set local matrix, changed parent, or parent world matrix recalculated since (the parent's
 * `version` counter against the node's `seen`). Recalculating unchanged inputs would yield the same
 * bits: the matrices are those the plain walk computes, at every instant it computes them. A node its
 * rule does not reach keeps, as with it, a late world matrix.
 */

/**
 * The slots of the nodes whose world matrix was recalculated (`version` moved), in order, whatever
 * recalculated it — the frame pass, a subtree's or a node's update, a read of a lazy leaf —: a
 * reader of the world matrices of some nodes reads those alone (`nodesMovedSince`, the grass's
 * undersides), never the nodes it watches. Bounded: a ring of 32768 slots (`SlotJournal`), a reader
 * left more than that behind reading every node it watches once. A slot of any tree: the page's
 * one tree is the only one a scene's node is a slot of.
 */
const moves = /* @__PURE__ */ createSlotJournal(1 << 15)

/** How many world matrices were recalculated since the page loaded. */
export const worldMoves = () => moves.count

/** The slot of each node whose world matrix was recalculated from count `from` up to `to`
 *  (`worldMoves`, the count as the visit starts by default): `slotsNotedSince`. */
export const nodesMovedSince = (from: number, visit: (slot: number) => void, to?: number) =>
  slotsNotedSince(moves, from, visit, to)

/**
 * the world-needs-update mark. A node whose recomposition is cut carries a local matrix nobody
 * recomposes, and setting that matrix marks no reach flag: a rule that starts above would walk
 * past it. This is the mark the plain walk sets in that case, and the only way to set it here.
 */
export function markNodeWorldNeedsUpdate(tree: TransformTree, node: number) {
  tree.flags[node] |= NODE_WORLD_NEEDS_UPDATE
}

/** The local matrix from the node's position, rotation and scale. */
function composeLocal(tree: TransformTree, node: number) {
  const { position, quaternion, scale } = tree
  composeMatrix4At(
    tree.localViews[node],
    0,
    position,
    node * 3,
    quaternion,
    node * 4,
    scale,
    node * 3,
  )
}

/**
 * A reached node: local matrix recomposed if update is automatic and the pose written,
 * then world matrix = parent world × local (the local copied for a root) if an input has
 * changed. Flags are read once and written once, `worldNeedsUpdate` included: cleared by
 * the subtree update, set by the node update under automatic update.
 */
export function refreshNode(tree: TransformTree, node: number, fromWorldMatrix: boolean) {
  const flags = tree.flags[node],
    auto = (flags & NODE_AUTO_UPDATE) !== 0,
    compose = auto && (flags & NODE_TRS_DIRTY) !== 0
  if (compose) composeLocal(tree, node)
  let next = compose ? flags & ~NODE_TRS_DIRTY : flags
  if (fromWorldMatrix) {
    if (auto) next |= NODE_WORLD_NEEDS_UPDATE
  } else next &= ~NODE_WORLD_NEEDS_UPDATE
  const parent = tree.parent[node],
    version = tree.version,
    changed = compose || (flags & NODE_LOCAL_CHANGED) !== 0
  if (parent < 0) {
    if (changed) {
      copyMatrix4(tree.worldViews[node], tree.localViews[node])
      tree.seen[node] = 0
      version[node] = (version[node] + 1) >>> 0
      noteSlot(moves, node)
    }
  } else {
    const parentVersion = version[parent]
    if (changed || tree.seen[node] !== parentVersion) {
      multiplyMatrix4(tree.worldViews[node], tree.worldViews[parent], tree.localViews[node])
      tree.seen[node] = parentVersion
      version[node] = (version[node] + 1) >>> 0
      noteSlot(moves, node)
    }
  }
  tree.flags[node] = next & ~NODE_LOCAL_CHANGED
}

const stepWorldMatrix = (tree: TransformTree, node: number) => refreshNode(tree, node, true)

/**
 * The subtree update of `node` with `force`: the node and its whole subtree, parents first, and how many
 * nodes it walked — the subtree, whatever else shares the tree. A node is reached if it updates
 * automatically, if it is marked, or if `force` — that of the call for `node`, otherwise "the
 * parent was reached". Ancestors of `node` are not reread. The stamp of a walked node is
 * `2 · traversal + reached`: what its children read of it.
 */
export function updateNodeMatrixWorld(tree: TransformTree, node: number, force = false) {
  const { parent, stamp, flags } = tree
  const visited = nextStamp(tree) * 2,
    reach = NODE_AUTO_UPDATE | NODE_WORLD_NEEDS_UPDATE
  const reached = force || (flags[node] & reach) !== 0
  if (reached) refreshNode(tree, node, false)
  stamp[node] = reached ? visited | 1 : visited
  let walked = 1
  for (let j = nextInSubtree(tree, node, node); j >= 0; j = nextInSubtree(tree, j, node)) {
    walked++
    if (stamp[parent[j]] !== visited || (flags[j] & reach) !== 0) {
      refreshNode(tree, j, false)
      stamp[j] = visited | 1
    } else stamp[j] = visited
  }
  return walked
}

/**
 * The node update with `updateParents` and `updateChildren`: ancestors from the root toward `node` if
 * requested, the node, then its whole subtree if requested.
 */
export function updateNodeWorldMatrix(
  tree: TransformTree,
  node: number,
  updateParents: boolean,
  updateChildren: boolean,
) {
  if (updateParents) {
    const { chain, parent } = tree
    let links = 0
    for (let walk = parent[node]; walk >= 0; walk = parent[walk]) chain[links++] = walk
    while (links > 0) refreshNode(tree, chain[--links], true)
  }
  if (updateChildren) visitSubtree(tree, node, stepWorldMatrix)
  else refreshNode(tree, node, true)
}
