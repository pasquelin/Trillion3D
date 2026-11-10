import type { SHAPE } from './layout.ts'

/** One primitive part of a compound body, placed in the body's frame (`PART_WORDS`). */
export interface CompoundPart {
  shape: (typeof SHAPE)['box' | 'sphere' | 'capsule' | 'cylinder']
  size: readonly [number, number, number]
  position: ArrayLike<number>
  quaternion: ArrayLike<number>
}

/** One body as the ADD command carries it (`layout.ts`). */
export interface BodyRecord {
  /** The body's engine id: its slot and the slot's generation (`BODY_INDEX`). */
  id: number
  motion: number
  /** The body's filter (`CommandWriter.filter`): what it is to the others. */
  filter: number
  shape: (typeof SHAPE)[keyof typeof SHAPE]
  flags: number
  position: ArrayLike<number>
  quaternion: ArrayLike<number>
  /** Primitive sizes, a cooked shape's scale; unused for triangles and hulls. */
  size: readonly [number, number, number]
  /** Kilograms; 0 takes `density × volume`. */ mass: number
  density: number
  friction: number
  restitution: number
  gravityScale: number
  /** Speed lost per second, linear then angular; left out, `LINEAR_DAMPING` and `ANGULAR_DAMPING`. */
  damping?: readonly [number, number]
  /** Fastest spin, rad/s; left out, `MAX_ANGULAR_VELOCITY`. */ maxAngularVelocity?: number
  /** A dynamic body's centre of mass moved off its shape's, metres in the body's frame at its
   *  scale; left out, none. */
  centerOfMassOffset?: readonly [number, number, number]
  /** A dynamic body's inertia scaled along its axes (`commands.cpp` modifyMass); left out, 1. */
  inertiaScale?: readonly [number, number, number]
  /** The collision group of the model it is of, whose ragdoll never meets it (`ADD_AT.owner`);
   *  left out, none. */
  owner?: number
  vertices?: ArrayLike<number>
  indices?: ArrayLike<number>
  /** A compound's parts (shape `SHAPE.compound`). */
  parts?: readonly CompoundPart[]
  /** A primitive's or a cooked shape's mass frame, 3 or 12 floats (`ADD_WORDS`). */
  massFrame?: readonly number[]
}
