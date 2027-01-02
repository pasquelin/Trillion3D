import { HEIGHT_FIELD_HOLE, SHAPE } from '../../../../sdk-core/src/physics/layout.ts'
import {
  bodyCollision,
  channelsMeet,
  type ResolvedCollision,
} from '../../../../sdk-core/src/physics/collisionChannels.ts'
import type { ObjectPhysics } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import { physicsMatterOf } from '../../../../sdk-core/src/physics/matter.ts'
import { holdsPush } from '../../../../sdk-core/src/physics/pushes.ts'
import { isSoftType } from '../../../../sdk-core/src/physics/soft/soft.ts'
import type { ResolvedShape } from '../../../../sdk-core/src/physics/shape.ts'
import { bodyFrom, type Shape } from '../../../../physics-jolt-wasm/web/src/body.ts'
import type { Primitive } from '../../../../physics-jolt-wasm/web/src/shape.ts'
import type { Bodied } from '../bodies/bodied.ts'
import type { MadeBody } from '../bodies/bodies.ts'

/** What debris are to the others: the collision of a decorative body that names none. */
const DEBRIS = bodyCollision({ type: 'dynamic', decorative: true })

const collisionOf = (p: ObjectPhysics): ResolvedCollision | undefined =>
  isSoftType(p.type)
    ? undefined
    : bodyCollision({
        ...{ type: p.type, sensor: p.sensor },
        ...{ decorative: p.decorative, collision: p.collision },
      })

/** Whether debris stop on the body of `p` in the simulation. */
export function stopsDebris(p: ObjectPhysics) {
  const collision = collisionOf(p)
  return !!collision?.physics && channelsMeet(collision, DEBRIS) === 'stop'
}

/** A primitive's shape as the physics library names it; none for a tapered cylinder, which it has
 *  no name for. */
function primitiveOf(
  shape: ResolvedShape['shape'],
  size: ArrayLike<number>,
): Primitive | undefined {
  if (shape === SHAPE.box) return { type: 'box', halfExtents: size }
  if (shape === SHAPE.sphere) return { type: 'sphere', radius: size[0] }
  if (shape === SHAPE.capsule) return { type: 'capsule', halfHeight: size[0], radius: size[1] }
  if (shape === SHAPE.cylinder && !size[2])
    return { type: 'cylinder', halfHeight: size[0], radius: size[1] }
  return undefined
}

/** A height field's shape, read from its ADD words (`heightFieldShape`); none where a material has a
 *  friction or a restitution of its own, which the driver reads for a whole body. */
function fieldOf(size: ArrayLike<number>, words: Uint32Array): Shape | undefined {
  const floats = new Float32Array(words.buffer, words.byteOffset, words.length)
  const samples = words[0],
    heightsAt = 2 + 2 * words[1],
    ranksAt = heightsAt + samples * samples
  if (!floats.subarray(2, heightsAt).every(Number.isNaN)) return undefined
  return {
    ...{ type: 'heightField', samples, scale: size },
    heights: floats.subarray(heightsAt, ranksAt),
    holes: words.subarray(ranksAt).map((rank) => (rank === HEIGHT_FIELD_HOLE ? 1 : 0)),
  }
}

/** `resolved` as the physics library names it; none for a shape it has no name for. */
function shapeOf({ shape, size, vertices, indices, parts }: ResolvedShape): Shape | undefined {
  if (shape === SHAPE.hull) return { type: 'hull', points: vertices! }
  if (shape === SHAPE.triangles) return { type: 'mesh', positions: vertices!, indices: indices! }
  if (shape === SHAPE.heightField) return fieldOf(size, indices!)
  if (shape !== SHAPE.compound) return primitiveOf(shape, size)
  const named = parts!.map((part) => ({
    ...{ shape: primitiveOf(part.shape, part.size)!, position: part.position },
    rotation: part.quaternion,
  }))
  return named.every((part) => part.shape) ? { type: 'compound', parts: named } : undefined
}

/** The body of `mesh`, made as `made`, as the physics library takes it: `debris` where it is
 *  dynamic, else static. None where the library has no such body. */
export function libraryBody(mesh: Bodied, made: Pick<MadeBody, 'pose' | 'shape'>) {
  const p = mesh.physics,
    matter = physicsMatterOf(mesh.material),
    shape = shapeOf(made.shape)
  if (!shape) return undefined
  const common = {
    ...{ shape, position: made.pose.position, rotation: made.pose.quaternion },
    friction: p.friction ?? matter.friction,
    restitution: p.restitution ?? matter.restitution,
  }
  try {
    if (p.type === 'static') return bodyFrom({ ...common, motion: 'static' })
    return bodyFrom({
      ...common,
      ...{ role: 'debris', mass: p.mass || undefined, density: matter.density },
      ...{ linear: p.velocity.elements, angular: p.angularVelocity.elements },
      ...{ gravityScale: p.gravityScale, maxAngularVelocity: p.maxAngularVelocity },
      ...{ damping: [p.damping.linear, p.damping.angular], continuous: p.ccd },
    })
  } catch (error) {
    // A number the library refuses: Jolt holds the body, as ever.
    if (error instanceof RangeError) return undefined
    throw error
  }
}

/** Whether `mesh`'s body asks for nothing that the GPU driver does otherwise than Jolt: a decorative
 *  body that moves, drawn alone, which no contact, sensor, channel, cast or push of the page's
 *  concerns. Its joints hand it back as they are made (`engineIdOf`). */
export function fliesAlone(mesh: Bodied, { asleep }: Pick<MadeBody, 'asleep'>) {
  const p = mesh.physics
  return [
    p.type === 'dynamic' && p.decorative && mesh.isMesh && mesh.visible && !asleep,
    !p.sensor && !p.listens && !p.ccd && !p.collision && !holdsPush(p),
    p.centerOfMassOffset.every((v) => v === 0) && p.inertiaScale.every((v) => v === 1),
    !mesh.children.length,
  ].every(Boolean)
}
