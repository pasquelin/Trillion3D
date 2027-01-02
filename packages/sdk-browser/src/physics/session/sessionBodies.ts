import type { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import type { PhysicsBudget } from '../../../../sdk-core/src/physics/options.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { ObjectPhysics } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import { createPhysicsBodies } from '../bodies/bodies.ts'
import { createPhysicsJoints } from '../joint/joints.ts'
import { createPhysicsPoses } from '../poses.ts'
import { createSessionHost } from './sessionHost.ts'
import { createPendingPushes } from './sessionPushes.ts'
import { createPendingFields } from './sessionFields.ts'
import type { SessionState } from './sessionLink.ts'
import type { Pace } from '../step/stepClock.ts'
import type { SessionParts, WantedPhysics } from './sessionParts.ts'

/** The drawn poses, the simulated bodies and their joints, and the forces the page applied, for the
 *  next frame: a body the host reports changed goes to `stale`, and the scene is reconciled before
 *  the next frame. */
export function createSessionBodies(
  parts: {
    writer: CommandWriter
    budget: Readonly<PhysicsBudget>
    root: Object3D
    pace: Pace
    retired: WeakSet<ObjectPhysics>
    stale: Set<Object3D>
    s: SessionState
    invalidate: () => void
    /** The character's capsule, whose contacts name its eye (`SessionParts.touched`). */
    touched: SessionParts['touched']
  },
  wanted: WantedPhysics,
) {
  const { writer, budget, root, pace, stale, s, invalidate, retired, touched } = parts
  const pushes = createPendingPushes(),
    fields = createPendingFields()
  const host = createSessionHost(
    writer,
    () => bodies.meshes,
    (mesh) => {
      if (mesh) stale.add(mesh)
      s.dirty = true
    },
    invalidate,
    pushes,
    fields,
    () => bodies.gpu.debris,
  )
  const poses = createPhysicsPoses(budget.bodies, root, pace)
  const bodies = createPhysicsBodies(
    writer,
    budget,
    host,
    root,
    poses.state,
    pace,
    retired,
    touched,
  )
  const joints = createPhysicsJoints(writer, bodies, invalidate)
  /** A body leaving takes its joints and vehicles; out for good (asleep, diverged), they break. */
  const retire = (index: number, forGood = false) => {
    if (forGood) joints.retired(bodies.slots.physicsAt(index), wanted.joints)
    bodies.retire(index)
    s.dirty = true
  }
  return { poses, bodies, joints, retire, pushes, fields }
}
