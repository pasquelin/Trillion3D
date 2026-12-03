/** One joint as the JOINT command carries it (`../layout.ts` JOINT_WORDS). */
export interface JointRecord {
  /** The joint's slot and generation. */ id: number
  /** `JOINT`. */ kind: number
  /** The bodies' engine ids; `NO_INDEX` for the world. */ a: number
  b: number
  /** Each end's `point, axis, normal`, nine numbers in its body's own frame. */
  frameA: readonly number[]
  frameB: readonly number[]
  /** `limit min, limit max, spring frequency, spring damping`. */ limits: readonly number[]
  /** `MOTOR` mode, target, max force (0: no bound) and a six-DOF's axis (0 to 5). */
  motor: { mode: number; target: number; maxForce: number; axis: number }
  /** Newtons past which it breaks; 0 never. */ breakForce: number
  /** N·m of torque past which it breaks; 0 never. */ breakTorque: number
  /** Whether its two bodies pass through each other while it holds (`JointOptions.collide`
   *  false). */
  apart: boolean
  /** The kind's own words (`../layout.ts` JOINT): an advanced joint's swing, axes, track, wheels or
   *  ratio; none for the others. */
  extra: readonly number[]
}
