import { rotateByQuaternion } from '../../../../math/src/quaternion/quaternion.ts'
import { SHAPE } from '../../../../sdk-core/src/physics/layout.ts'
import type { ResolvedShape } from '../../../../sdk-core/src/physics/shape.ts'

/** The volume of a primitive of kind `shape` and sizes `size` (`ResolvedShape`), m³, as the module
 *  weighs it at one density (Jolt's `GetMassProperties`): a box's whole, a capsule's cylinder and
 *  two half spheres, a tapered cylinder's frustum. */
function primitiveVolume(shape: number, size: readonly number[]) {
  if (shape === SHAPE.box) return 8 * size[0] * size[1] * size[2]
  if (shape === SHAPE.sphere) return (4 / 3) * Math.PI * size[0] ** 3
  if (shape === SHAPE.capsule) return Math.PI * size[1] ** 2 * (2 * size[0] + (4 / 3) * size[1])
  if (shape !== SHAPE.cylinder) return 0
  const [half, top] = size,
    bottom = size[2] || top
  return ((2 * Math.PI * half) / 3) * (top * top + top * bottom + bottom * bottom)
}

/** How far up its centre a primitive's centre of mass stands, m: a tapered cylinder's is nearer
 *  its wider end, as the module makes it (Jolt's `TaperedCylinderShape`); any other's, 0. */
function primitiveRise(shape: number, size: readonly number[]) {
  if (shape !== SHAPE.cylinder || !size[2]) return 0
  const [half, top, bottom] = size,
    h = 2 * half
  const fromBottom =
    (h * (3 * top * top + 2 * bottom * top + bottom * bottom)) /
    (4 * (top * top + bottom * top + bottom * bottom))
  return fromBottom - half
}

/** A compound part's turned rise, scratch written and read at once. */
const risen = new Float64Array(3)

/**
 * The centre of mass of a body's resolved `shape`, metres in its node's frame at its scale, as the
 * module makes the shape — what a kinematic body's velocity is read at (`kinematic.taken`), the
 * point the simulation moves (`Body::MoveKinematic`): a primitive's centre, a tapered cylinder's
 * risen to its wider end; a mesh's origin (Jolt's `MeshShape`, of no volume); a compound's parts
 * weighed by their volumes (`StaticCompoundShape`). A hull's, which the module finds as the
 * centroid of the hull it builds and the page never builds, is taken at the middle of the box its
 * vertices span: exact for a hull symmetric about it — a door, a plank, a wheel —, inside it for
 * any other. A cooked shape's is the one its mass frame names, read where it is made; a height
 * field never moves: the origin.
 */
export function centreOf(shape: ResolvedShape): [number, number, number] {
  const { vertices, parts } = shape
  const centre: [number, number, number] = [0, 0, 0]
  if (shape.shape === SHAPE.hull && vertices) {
    const low = [Infinity, Infinity, Infinity],
      high = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < vertices.length; i += 3)
      for (let k = 0; k < 3; k++) {
        low[k] = Math.min(low[k], vertices[i + k])
        high[k] = Math.max(high[k], vertices[i + k])
      }
    if (vertices.length) for (let k = 0; k < 3; k++) centre[k] = (low[k] + high[k]) / 2
    return centre
  }
  if (!parts) {
    centre[1] = primitiveRise(shape.shape, shape.size)
    return centre
  }
  let total = 0
  for (const { shape: kind, size, position, quaternion } of parts) {
    const weight = primitiveVolume(kind, size)
    rotateByQuaternion(risen, quaternion, 0, primitiveRise(kind, size), 0)
    for (let k = 0; k < 3; k++) centre[k] += (position[k] + risen[k]) * weight
    total += weight
  }
  if (total > 0) for (let k = 0; k < 3; k++) centre[k] /= total
  return centre
}
