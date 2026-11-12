import type { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import type { PhysicsHost } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import { physicsMatterOf } from '../../../../sdk-core/src/physics/matter.ts'
import { physicsFlags } from '../bodies/bodies.ts'
import type { Bodied } from '../bodies/bodied.ts'
import type { createPendingPushes } from './sessionPushes.ts'

/**
 * What a session's bodies call when the page changes one (`mesh.physics`): each change becomes a
 * command for the next frame, and the frame is asked for; a force or a torque waits in `pushes`
 * for the frame that sends it, which knows the time it acts over. `meshes` are the session's
 * bodies; `rebuild` marks one to be rebuilt (`null`: the body is gone, the scene is reconciled all
 * the same).
 */
export function createSessionHost(
  writer: CommandWriter,
  meshes: () => readonly (Bodied | null)[],
  rebuild: (mesh: Bodied | null) => void,
  invalidate: () => void,
  pushes: ReturnType<typeof createPendingPushes>,
): PhysicsHost {
  return {
    rebuild(body) {
      rebuild(meshes()[body._index] ?? null)
      invalidate()
    },
    velocity(body) {
      writer.velocity(body._index, body.velocity.elements)
      invalidate()
    },
    impulse(body, x, y, z) {
      writer.impulse(body._index, [x, y, z])
      invalidate()
    },
    angularVelocity(body) {
      writer.angularVelocity(body._index, body.angularVelocity.elements)
      invalidate()
    },
    force(body, force, point) {
      // A zero force through the centre of mass is no push and wakes nothing, as Unreal's AddForce
      // (`FChaosStateOps::AddForce`); through a point, as a torque, it wakes the body as there.
      if (!point && force.x === 0 && force.y === 0 && force.z === 0) return
      pushes.force(body, force, point)
      invalidate()
    },
    torque(body, torque) {
      pushes.torque(body, torque)
      invalidate()
    },
    wake(body) {
      writer.wake(body._index)
      invalidate()
    },
    ...settingsSent(writer, meshes, invalidate),
  }
}

/** What a page's write of a body's settings sends again in place, read from the body itself and
 *  the mesh in its slot — which may hold no physics since, or another not made yet —: its gravity
 *  scale and matter (`tune`), its flags (`flagged`), a region of its height field
 *  (`heightField`); each asks for the frame. */
function settingsSent(
  writer: CommandWriter,
  meshes: () => readonly (Bodied | null)[],
  invalidate: () => void,
): Pick<PhysicsHost, 'tune' | 'flagged' | 'heightField'> {
  return {
    tune(body) {
      const mesh = meshes()[body._index]
      if (!mesh) return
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
      if (mesh) writer.flags(body._index, physicsFlags(body, mesh.visible))
      invalidate()
    },
    heightField(body, what, region) {
      const field = body.shape
      if (field?.type !== 'heightField') return
      const heights = what === 'heights',
        side = heights ? field.sampleCount : field.sampleCount - 1
      writer.heightFieldWrite(
        body._index,
        what,
        region,
        heights ? field.heights : field.quadMaterials,
        side,
      )
      invalidate()
    },
  }
}
