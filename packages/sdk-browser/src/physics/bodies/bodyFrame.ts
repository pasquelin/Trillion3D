import { decomposeMatrix4 } from '../../../../math/src/matrix/matrix4Trs.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import { SHAPE } from '../../../../sdk-core/src/physics/layout.ts'
import type { ResolvedShape } from '../../../../sdk-core/src/physics/shape.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { resolveCameraWorld } from '../../camera/world.ts'

const position = new Vector3(),
  turn = new Quaternion(),
  size = new Vector3()
/** The pose `worldPoseOf` answers: one object over its scratch, so a call allocates nothing. */
const pose = { position: position.elements, quaternion: turn.elements, scale: size }

/** A node's world position, quaternion and scale, the one decomposition of its world matrix by the
 *  core (`decomposeMatrix4`) — the engine reads the node's sixteen floats, it does not compute with
 *  its matrix —, in scratch every caller shares, the answer included: read them at once. */
export function worldPoseOf(node: Object3D) {
  const world = resolveCameraWorld(node).matrixWorld.elements
  decomposeMatrix4(world, position.elements, turn.elements, size.elements)
  return pose
}

/** How far a primitive of kind `shape` and sizes `size` (`ResolvedShape`, at its scale) reaches
 *  from its centre: a box its corner, a sphere its radius, a capsule its tip, a cylinder the rim of
 *  its wider end; 0 for any other. */
function primitiveReach(shape: number, size: ArrayLike<number>) {
  if (shape === SHAPE.box) return length3(size[0], size[1], size[2])
  if (shape === SHAPE.sphere) return size[0]
  if (shape === SHAPE.capsule) return size[0] + size[1]
  if (shape === SHAPE.cylinder) return length3(size[0], Math.max(size[1], size[2]), 0)
  return 0
}

/** The distance from the origin of the farthest of `vertices`, three numbers each. */
function farthestVertex(vertices: Float32Array) {
  let most = 0
  for (let i = 0; i < vertices.length; i += 3) {
    const x = vertices[i],
      y = vertices[i + 1],
      z = vertices[i + 2]
    most = Math.max(most, x * x + y * y + z * z)
  }
  return Math.sqrt(most)
}

/**
 * The reach a moving body's tiles are loaded around, cached when its slot is claimed: how far its
 * resolved `shape` — at its world scale, in its own frame — lies at most from its origin, the
 * point the tiles measure from (`moversOf`): a primitive's farthest point, a compound's farthest
 * part (its offset and its own reach), a hull's farthest vertex. Read from what collides, never
 * from what is drawn: a group, which draws nothing of its own, reaches as far as its declared
 * shape, and so does a mesh whose shape is declared past its geometry.
 */
export function reachOf(shape: ResolvedShape) {
  if (shape.vertices) return farthestVertex(shape.vertices)
  if (!shape.parts) return primitiveReach(shape.shape, shape.size)
  let most = 0
  for (const { shape: kind, size, position: at } of shape.parts)
    most = Math.max(most, length3(at[0], at[1], at[2]) + primitiveReach(kind, size))
  return most
}
