import { Matrix4 } from '../../../sdk-core/src/world/math/matrix4.ts'
import { Quaternion } from '../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../sdk-core/src/world/math/vector3.ts'
import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { hangsUnder } from '../../../sdk-core/src/world/object/hangsUnder.ts'
import { resolveCameraWorld } from '../camera/world.ts'
import type { CommandWriter } from '../../../sdk-core/src/physics/commands.ts'
import { worldPoseOf } from './bodies/bodyFrame.ts'
import type { NodeMove } from './cooked/cookedBodies.ts'

const world = new Matrix4(),
  at = new Vector3(),
  turn = new Quaternion(),
  size = new Vector3()

/**
 * Poses `node` at the world pose `position[p]`, `quaternion[q]`, of world scale `scale[p]`: the
 * pose made local to its parent, which a node nested under others — a compiled model's, under
 * its ancestors and its model — is posed by. Its place and turn are written quietly, into its
 * numbers and the transform tree (`readPose`): its caller tells the world (`SceneLink.posed`),
 * and the physics hears nothing of its own write. Its scale, its body's, stays. `inverse` gives the
 * inverse of the world matrix of a parent.
 */
function placeNode(
  node: Object3D,
  position: ArrayLike<number>,
  p: number,
  quaternion: ArrayLike<number>,
  q: number,
  scale: ArrayLike<number>,
  inverse: (parent: Object3D) => Matrix4,
) {
  at.set(position[p], position[p + 1], position[p + 2])
  turn.set(quaternion[q], quaternion[q + 1], quaternion[q + 2], quaternion[q + 3])
  world.compose(at, turn, size.set(scale[p], scale[p + 1], scale[p + 2]))
  if (node.parent) world.premultiply(inverse(node.parent))
  world.decompose(at, turn, size)
  poseQuietly(node, at.elements, turn.elements)
}

/** Writes `node`'s local place `p` and turn `q` (from their first numbers) quietly, into its
 *  numbers and the transform tree: no listener runs, and its caller tells the world
 *  (`SceneLink.posed`) — the one way the physics poses a node of a model (a body's, a ragdoll's
 *  bone). */
export function poseQuietly(node: Object3D, p: ArrayLike<number>, q: ArrayLike<number>) {
  const e = node.position.elements
  for (let k = 0; k < 3; k++) e[k] = p[k]
  node.quaternion.set(q[0], q[1], q[2], q[3], true)
  node.setPosition(p[0], p[1], p[2])
  node.setQuaternion(q[0], q[1], q[2], q[3])
}

/** Poses `node` in the world as `placeNode` does, alone: as quietly, its caller telling the world. */
export function placeInWorld(
  node: Object3D,
  position: ArrayLike<number>,
  quaternion: ArrayLike<number>,
  { x, y, z }: { x: number; y: number; z: number },
) {
  const { inverse } = createParentInverses()
  placeNode(node, position, 0, quaternion, 0, [x, y, z], inverse)
}

/** The inverse world matrix of each parent a batch placed a node under, however many siblings
 *  share it: its ancestors are placed before it (`order`), so it is final when first asked. */
function createParentInverses() {
  const inverses = new Map<Object3D, Matrix4>(),
    spare: Matrix4[] = []
  const inverse = (parent: Object3D) => {
    let matrix = inverses.get(parent)
    if (!matrix) {
      matrix = (spare[inverses.size] ??= new Matrix4()).fromArray(
        resolveCameraWorld(parent).matrixWorld.elements,
      )
      matrix.invert()
      inverses.set(parent, matrix)
    }
    return matrix
  }
  return { inverse, forget: () => inverses.clear() }
}

/**
 * The slots of the placer (`placer.ts`) that pose a node nested under others: their world poses
 * kept in its `position`, `quaternion` and `scale`, by slot, each written as its node's local
 * pose (`placeNode`).
 */
export function createNestedNodes(
  position: Float64Array,
  quaternion: Float64Array,
  scale: Float64Array,
) {
  const nodes = new Map<number, Object3D>()
  const { inverse, forget } = createParentInverses()
  /** Each slot's depth in the tree, as `order` sorts by. */
  const depths = new Int32Array(position.length / 3)
  /** Slot `index` drawn where its node `target` stands now. */
  const read = (index: number, target: Object3D) => {
    const pose = worldPoseOf(target)
    position.set(pose.position, index * 3)
    quaternion.set(pose.quaternion, index * 4)
  }
  /** The walk `follow` runs, its ancestor and its hold: its step made once (`createMoveFollower`). */
  let ancestor: Object3D | null = null,
    holding: ((index: number) => void) | null = null
  const followOne = (node: Object3D, index: number) => {
    if (!hangsUnder(node, ancestor!)) return
    read(index, node)
    holding!(index)
  }
  return {
    /** Slot `index` poses `target`, of world scale `size`, from where it stands. */
    bind(index: number, target: Object3D, size: readonly number[]) {
      nodes.set(index, target)
      read(index, target)
      scale.set(size, index * 3)
    },
    /** Slot `index`'s pose written to its node: that node, which the world is to hear of. */
    place(index: number) {
      const node = nodes.get(index)!
      placeNode(node, position, index * 3, quaternion, index * 4, scale, inverse)
      return node
    },
    /** A batch is over: the parents' matrices are asked again by the next. */
    forgetParents: forget,
    drop: (index: number) => void nodes.delete(index),
    /** `slots` sorted so each node comes after every ancestor of it among them (by depth). */
    order(slots: number[]) {
      for (const index of slots) {
        let d = 0
        for (let at = nodes.get(index)!.parent; at; at = at.parent) d++
        depths[index] = d
      }
      slots.sort((a, b) => depths[a] - depths[b])
    },
    clear: () => nodes.clear(),
    /** `ancestor` moved (a page's move): each node under it, or it, is drawn from where it stands
     *  now, and `hold` keeps it there until its body's next tick, not back where its last tick was
     *  simulated before the move. */
    follow(moved: Object3D, hold: (index: number) => void) {
      ancestor = moved
      holding = hold
      nodes.forEach(followOne)
      ancestor = holding = null
    },
  }
}

/**
 * The walk of a moved node's nested bodies, made once: for the node `moved` the page moved, each
 * compiled node a body moves (`nested`, by slot) that is it or lies under it has its body put where
 * it stands now, and is drawn from there (`follow`), not back where its body's last tick left it.
 * The slots are walked by `forEach` and a step made here: a node posed every frame makes no pair,
 * iterator nor closure.
 */
export function createMoveFollower(
  nested: ReadonlyMap<number, NodeMove>,
  writer: Pick<CommandWriter, 'teleport'>,
  follow: (node: Object3D) => void,
) {
  let moved: Object3D | null = null
  const step = ({ node }: NodeMove, slot: number) => {
    if (!hangsUnder(node, moved!)) return
    const now = worldPoseOf(node)
    writer.teleport(slot, now.position, now.quaternion)
  }
  return (node: Object3D) => {
    moved = node
    nested.forEach(step)
    moved = null
    follow(node)
  }
}
