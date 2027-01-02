import type { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import type { ObjectPhysics, PhysicsHost } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import { physicsMatterOf } from '../../../../sdk-core/src/physics/matter.ts'
import { physicsFlags } from '../bodies/bodies.ts'
import type { Bodied } from '../bodies/bodied.ts'
import type { createPendingPushes } from './sessionPushes.ts'
import type { createPendingFields } from './sessionFields.ts'
import type { SessionDebris } from '../debris/sessionDebris.ts'

/**
 * What a session's bodies call when the page changes one (`mesh.physics`): each change becomes a
 * command for the next frame, and the frame is asked for; a force or a torque waits in `pushes`
 * for the frame that sends it, which knows the time it acts over, and a region of a height field in
 * `fields`, sent once a frame whatever the writes over it. `meshes` are the session's
 * bodies; `rebuild` marks one to be rebuilt (`null`: the body is gone, the scene is reconciled all
 * the same). `debris` are the session's GPU debris, if any.
 */
export function createSessionHost(
  writer: CommandWriter,
  meshes: () => readonly (Bodied | null)[],
  rebuild: (mesh: Bodied | null) => void,
  invalidate: () => void,
  pushes: ReturnType<typeof createPendingPushes>,
  fields: ReturnType<typeof createPendingFields>,
  debris: () => SessionDebris | null = () => null,
): PhysicsHost {
  // What the page writes to a body reaches the module: one the GPU debris hold is handed to it first.
  const mine = (body: ObjectPhysics) => debris()?.touched(body._index)
  return {
    rebuild(body) {
      rebuild(meshes()[body._index] ?? null)
      invalidate()
    },
    // The scene is reconciled at the next frame: the node may have moved by then.
    left: (body) => void debris()?.handOver(body._index),
    velocity(body) {
      writer.velocity(body._index, asked(debris(), body, 'velocity'))
      invalidate()
    },
    impulse(body, x, y, z) {
      mine(body)
      writer.impulse(body._index, [x, y, z])
      invalidate()
    },
    angularVelocity(body) {
      writer.angularVelocity(body._index, asked(debris(), body, 'angularVelocity'))
      invalidate()
    },
    force(body, force, point) {
      // A zero force through the centre of mass is no push and wakes nothing; through a point, as a torque, it wakes the body as there.
      if (!point && force.x === 0 && force.y === 0 && force.z === 0) return
      mine(body)
      pushes.force(body, force, point)
      invalidate()
    },
    torque(body, torque) {
      mine(body)
      pushes.torque(body, torque)
      invalidate()
    },
    wake(body) {
      mine(body)
      writer.wake(body._index)
      invalidate()
    },
    heightField(body, what, region) {
      fields.keep(body, what, region)
      mine(body)
      invalidate()
    },
    ...settingsSent(writer, meshes, invalidate, mine),
  }
}

/** The velocity the page wrote to `body`, kept as the GPU `debris` that hold it hand it to the module
 *  and tell it the ones it flew at. */
function asked(
  debris: SessionDebris | null,
  body: ObjectPhysics,
  which: 'velocity' | 'angularVelocity',
) {
  if (!debris?.holds(body._index)) return body[which].elements
  const written = [...body[which].elements]
  debris.handOver(body._index)
  const { elements } = body[which]
  elements.set(written)
  return elements
}

/** What a page's write of a body's settings sends again in place, read from the body itself and
 *  the mesh in its slot — which may hold no physics since, or another not made yet —: its gravity
 *  scale and matter (`tune`), its flags (`flagged`); each asks for the frame. */
function settingsSent(
  writer: CommandWriter,
  meshes: () => readonly (Bodied | null)[],
  invalidate: () => void,
  mine: (body: ObjectPhysics) => void,
): Pick<PhysicsHost, 'tune' | 'flagged'> {
  return {
    tune(body) {
      const mesh = meshes()[body._index]
      if (!mesh) return
      mine(body)
      const matter = physicsMatterOf(mesh.material)
      writer.gravityScale(body._index, body.gravityScale)
      writer.material(
        body._index,
        body.friction ?? matter.friction,
        body.restitution ?? matter.restitution,
      )
      invalidate()
    },
    flagged(body) {
      // The body's own flags: its mesh may hold no physics since, or another not made yet.
      const mesh = meshes()[body._index]
      if (mesh) {
        mine(body)
        writer.flags(body._index, physicsFlags(body, mesh.visible))
      }
      invalidate()
    },
  }
}
