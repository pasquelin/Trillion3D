import {
  BOX_VALUES,
  boxEmpty,
  boxFromPoints,
  boxIsEmpty,
  boxUnion,
} from '../../../../math/src/geometry/box.ts'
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

/** The half sides of the box about the centre a primitive of kind `shape` and sizes `size` lies
 *  within, along its own axes (a capsule and a cylinder stand along y); 0 for any other. */
function primitiveExtent(shape: number, size: ArrayLike<number>): [number, number, number] {
  let a = 0,
    b = 0,
    c = 0
  if (shape === SHAPE.box) {
    a = size[0]
    b = size[1]
    c = size[2]
  } else if (shape === SHAPE.sphere) a = b = c = size[0]
  else if (shape === SHAPE.capsule) {
    a = c = size[1]
    b = size[0] + size[1]
  } else if (shape === SHAPE.cylinder) {
    a = c = Math.max(size[1], size[2])
    b = size[0]
  }
  return [a, b, c]
}

/** A box along a body's own axes, `BOX_VALUES` bounds in the engine's box layout (`minX, minY,
 *  minZ, maxX, maxY, maxZ`), metres from its origin. */
export type BodyExtent = Float64Array

/**
 * The box along its own x, y and z a moving body's resolved `shape` lies within — at its world
 * scale, in its own frame, its lowest and highest corner (`BodyExtent`), the origin within it or
 * not —, cached when its slot is claimed: a primitive's sides about its origin, a hull's lowest and
 * highest vertex along each axis (`boxFromPoints`), a compound's parts (each about its offset by its
 * own sides, a turned part by its whole reach, `boxUnion`). What the grass reads of a body
 * (`bodiesNear`): how wide it stands along the ground and how far down it reaches, turned as its
 * node is — a mast 20 m tall is 40 cm wide, not a 20 m disk, and one whose origin is at its foot
 * reaches no lower than its foot.
 */
export function extentOf(shape: ResolvedShape): BodyExtent {
  const box = new Float64Array(BOX_VALUES)
  const { vertices, parts } = shape
  if (vertices) boxFromPoints(box, 0, vertices, 0, vertices.length / 3, 3)
  else if (!parts) {
    const [a, b, c] = primitiveExtent(shape.shape, shape.size)
    box.set([-a, -b, -c, a, b, c])
  } else {
    boxEmpty(box, 0)
    for (const { shape: kind, size, position: at, quaternion: q } of parts) {
      const turned = q[0] !== 0 || q[1] !== 0 || q[2] !== 0,
        r = turned ? primitiveReach(kind, size) : 0
      const [a, b, c] = turned ? [r, r, r] : primitiveExtent(kind, size)
      boxUnion(box, 0, at[0] - a, at[1] - b, at[2] - c, at[0] + a, at[1] + b, at[2] + c)
    }
  }
  // No vertex and no part: a point at its origin.
  if (boxIsEmpty(box, 0)) box.fill(0)
  return box
}
