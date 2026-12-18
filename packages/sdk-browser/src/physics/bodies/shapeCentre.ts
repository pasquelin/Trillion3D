import { TAU } from '../../../../math/src/constants.ts'
import { boxCenterFrom, boxFromPoints } from '../../../../math/src/geometry/box.ts'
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
  return ((TAU * half) / 3) * (top * top + top * bottom + bottom * bottom)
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

/** A compound part's turned rise, and a hull's vertices' box, scratch written and read at once. */
const risen = new Float64Array(3),
  span = new Float64Array(6)

/**
 * The page's estimate of the centre of mass of a body's resolved `shape`, metres in its node's
 * frame at its scale — what a kinematic body's velocity is read at (`kinematic.taken`), the point
 * the simulation moves (`Body::MoveKinematic`) — until the module tells the one of the shape it
 * built, once it added the body (`../joltModule.ts` `centred`, `kinematic.centred`), a step
 * later. Exact for a primitive, its centre, a tapered cylinder's risen to its wider end; a mesh,
 * its origin (Jolt's `MeshShape`, of no volume); a compound, its parts weighed by their volumes
 * (`StaticCompoundShape`). A hull's — the centroid of the volume of the hull the module builds,
 * which the page never builds — is guessed at the middle of the box its vertices span: right for
 * a hull symmetric about it (a door, a plank, a wheel), off by up to a quarter of its size along
 * an axis for any other (a wedge a sixth, a pyramid or a pointed rock a quarter) until the
 * module's comes. A cooked shape — whose points the
 * page never reads — is guessed at the origin here, at its mass frame's centre where it is made
 * (`../cooked/cookedBodies.ts`); a height field never moves: the origin.
 */
export function centreOf(shape: ResolvedShape): [number, number, number] {
  const { vertices, parts } = shape
  const centre: [number, number, number] = [0, 0, 0]
  if (shape.shape === SHAPE.hull && vertices) {
    if (!vertices.length) return centre
    boxFromPoints(span, 0, vertices, 0, vertices.length / 3)
    return boxCenterFrom(centre, 0, span, 0, 0, 0, 0)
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
