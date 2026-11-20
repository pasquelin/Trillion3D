import { JOINT, MOTOR } from '../../../../sdk-core/src/physics/layout.ts'
import type { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import {
  isJointPart,
  type Joint,
  type JointEnd,
} from '../../../../sdk-core/src/physics/joint/joint.ts'
import type { JointMotor } from '../../../../sdk-core/src/physics/joint/jointOptions.ts'
import { hasBody, type Bodied } from '../bodies/bodied.ts'
import type { createPhysicsBodies } from '../bodies/bodies.ts'
import { framesOf, sixDofAxis } from './jointFrames.ts'
import { createSimulatedIds, engineIdOf } from '../simulatedIds.ts'
import { reportThrown } from '../pageThrown.ts'

const motorOf = (motor: JointMotor | null) => ({
  mode: motor ? MOTOR[motor.mode] : MOTOR.off,
  target: motor?.target ?? 0,
  maxForce: motor?.maxForce ?? 0,
  axis: sixDofAxis(motor?.axis),
})

/** The limits a joint writes: a distance keeps its length, or stays within the limits from 0 up to
 *  its length, or up to the minimum when that is further; a pulley's rope slackens down to 0; the
 *  others have none. */
function limitsOf(joint: Joint, length: number) {
  const { limits, spring } = joint.options
  const distance = joint.kind === 'distance',
    rope = distance || joint.kind === 'pulley'
  const min = limits?.min ?? (!rope ? -Infinity : distance && !limits ? length : 0)
  const max = limits?.max ?? (rope ? Math.max(min, length) : Infinity)
  return [min, max, spring?.frequency ?? 0, spring?.damping ?? 0] as [
    number,
    number,
    number,
    number,
  ]
}

/** Whether `end` is a body out for good, its `physics` in `gone`: never a ragdoll's part, whose
 *  body is made and let go of with its ragdoll. */
const goneEnd = (gone: WeakSet<object>, end: JointEnd | null) =>
  !!end && !isJointPart(end) && hasBody(end) && gone.has(end.physics)

/** The joints made in the simulation, and how a joint is made there or taken out. */
function createJointLinks(
  writer: CommandWriter,
  bodies: ReturnType<typeof createPhysicsBodies>,
  invalidate: () => void,
) {
  /** The engine ids each made joint connects. */
  const made = new Map<Joint, { a: number; b: number }>()
  const slots = createSimulatedIds<Joint>()
  const host: NonNullable<Joint['_host']> = {
    motor(joint) {
      writer.motor(joint._id, motorOf(joint.motor))
      invalidate()
    },
  }
  /** The engine id of a joint end: `NO_INDEX` for the world, -1 while its body is not simulated —
   *  a ragdoll's part's while its ragdoll is made. */
  const idOf = (end: JointEnd | null) =>
    end && isJointPart(end) ? end._engine : engineIdOf(bodies, end)
  const drop = (joint: Joint) => {
    writer.unjoint(joint._id)
    slots.release(joint._id)
    made.delete(joint)
    joint._host = null
    joint._id = -1
  }
  const connect = (joint: Joint) => {
    const a = idOf(joint.a),
      b = idOf(joint.b)
    if (a < 0 || b < 0 || joint._host) return
    const frames = (joint._frames ??= framesOf(joint))
    const id = slots.take(joint)
    writer.joint({
      id,
      kind: JOINT[joint.kind],
      a,
      b,
      frameA: frames.a,
      frameB: frames.b,
      limits: limitsOf(joint, frames.length),
      motor: motorOf(joint.motor),
      breakForce: joint.options.breakForce ?? 0,
      breakTorque: joint.options.breakTorque ?? 0,
      apart: joint.options.collide === false,
      extra: frames.extra,
    })
    made.set(joint, { a, b })
    joint._host = host
    joint._id = id
  }
  return { made, slots, idOf, drop, connect }
}

/**
 * The joints of a session: which are made in the simulation, under which id (a slot and its
 * generation, as a body's engine id). A joint is made once both its bodies are simulated, and
 * taken out when one leaves, is rebuilt, or the joint is removed or breaks — as it does when a
 * body leaves for good. A ragdoll's part's body is made and let go of with its ragdoll, which the
 * session reconciles first: a joint on it is made again with it.
 */
export function createPhysicsJoints(
  writer: CommandWriter,
  bodies: ReturnType<typeof createPhysicsBodies>,
  invalidate: () => void,
) {
  const { made, slots, idOf, drop, connect } = createJointLinks(writer, bodies, invalidate)
  /** The `physics` of the bodies out for good (asleep decorative, or diverged), until set anew:
   *  a joint on one breaks. */
  const gone = new WeakSet<object>()
  const out = (end: JointEnd | null) => goneEnd(gone, end)
  /** Out of the simulation, and told it broke: what a handler throws is reported, the
   *  session's work goes on (`reportThrown`). */
  const snap = (joint: Joint) => {
    drop(joint)
    joint._break(reportThrown)
  }
  return {
    /** Brings the made joints in line with `joints` and with the bodies, after the bodies are;
     *  a joint on a body out for good (`retired`) breaks rather than waits for it. */
    reconcile(joints: ReadonlySet<Joint>) {
      for (const [joint, ends] of made)
        if (!joints.has(joint) || idOf(joint.a) !== ends.a || idOf(joint.b) !== ends.b) drop(joint)
      for (const joint of joints) {
        if (joint.broken || made.has(joint)) continue
        if (out(joint.a) || out(joint.b)) joint._break(reportThrown)
        else connect(joint)
      }
    },
    /** The body made with `physics` (not one the page set since) leaves the simulation for good,
     *  asleep decorative or diverged: each joint of `joints` made on it breaks now, one added
     *  later at `reconcile`; one the page removed since only leaves. */
    retired(physics: Bodied['physics'] | null, joints: ReadonlySet<Joint>) {
      if (!physics) return
      gone.add(physics)
      for (const joint of made.keys())
        if (out(joint.a) || out(joint.b)) (joints.has(joint) ? snap : drop)(joint)
    },
    /** The joints the simulation broke, by id: out, and told. */
    broke(ids: readonly number[]) {
      for (const id of ids) {
        const joint = slots.of(id)
        if (joint) snap(joint)
      }
      invalidate()
    },
    clear() {
      for (const joint of [...made.keys()]) drop(joint)
    },
  }
}
