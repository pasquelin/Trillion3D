import { tellEach } from '../../runtime/listeners.ts'
import type { Quaternion } from '../../world/math/quaternion.ts'
import type { Vector3 } from '../../world/math/vector3.ts'
import type { Object3D } from '../../world/object/object3d.ts'
import type { JointKind, JointMotor, JointOptions } from './jointOptions.ts'

/** A body a joint holds that is no node of the scene: a ragdoll's part (`RagdollPartControl`) —
 *  its body's engine id while it is simulated, else -1, and where it stands in the world. */
export interface JointPart {
  /** Its body's engine id while its ragdoll is made in the simulation, else -1: the joint waits. */
  readonly _engine: number
  /** Where its body stands in the world now: the joint's frames on it are read from there. */
  readonly position: Readonly<Vector3>
  /** Its body's turn in the world now. */
  readonly quaternion: Readonly<Quaternion>
}
/** What a joint holds: a node's body, or a ragdoll's part. */
export type JointEnd = Object3D | JointPart
/** Whether `end` is a ragdoll's part. */
export const isJointPart = (end: JointEnd): end is JointPart => '_engine' in end

/** The options each kind has, past `anchor`, `anchorB`, `axis` and `breakForce`. */
const ALL = ['limits', 'spring', 'motor'] as const
type Tuning =
  (typeof ALL)[number] | 'axes' | 'axisB' | 'path' | 'loop' | 'follow' | 'over' | 'ratio'
const TUNINGS: Record<JointKind, readonly Tuning[]> = {
  fixed: [],
  point: [],
  hinge: ALL,
  slider: ALL,
  distance: ['limits', 'spring'],
  cone: ['limits'],
  swingTwist: ['limits', 'motor'],
  sixDof: ['axes', 'spring', 'motor'],
  path: ['path', 'loop', 'follow', 'motor'],
  pulley: ['over', 'ratio', 'limits'],
  gear: ['axisB', 'ratio'],
  rackAndPinion: ['axisB', 'ratio'],
}
const OPTIONS = [...new Set(Object.values(TUNINGS).flat())]
const refuse = (kind: JointKind, tuning: Tuning) => {
  if (!TUNINGS[kind].includes(tuning)) throw new RangeError(`A ${kind} joint has no ${tuning}.`)
}
/** What a kind cannot be made without: a second body, a track, the wheels. */
function required(kind: JointKind, b: JointEnd | null, options: JointOptions) {
  if (!b && (kind === 'pulley' || kind === 'gear' || kind === 'rackAndPinion'))
    throw new RangeError(`A ${kind} joint connects two bodies.`)
  if (kind === 'path' && (options.path?.length ?? 0) < 2)
    throw new RangeError('A path joint needs a path of two points or more.')
  if (kind === 'pulley' && !options.over) throw new RangeError('A pulley joint needs its wheels.')
}

/**
 * A joint between two bodies, or a body and the world (`b` null), made by `joint.*` and added to
 * the simulation by `world.physics.add`. A body is a node's, or a ragdoll's part's
 * (`ragdoll.part('hand', 1)`). It holds while both bodies are simulated, and until it breaks.
 */
export class Joint {
  private _motor: JointMotor | null
  private _broken = false
  private readonly handlers = new Set<() => void>()
  /** The world simulating this joint, set while it does: what a write on it asks of the
   *  simulation — the motor changed. */
  _host: { motor(joint: Joint): void } | null = null
  /** The joint's id in the simulation (slot and generation), -1 outside one. */ _id = -1
  /** Each end's `point, axis, normal` in its body's frame, and the kind's own words (a path's
   *  track in `b`'s), fixed when first made. */
  _frames: { a: number[]; b: number[]; length: number; extra: number[] } | null = null

  /** What the joint is. */ readonly kind: JointKind
  /** The first body. */ readonly a: JointEnd
  /** The second body, or `null` for the world. */ readonly b: JointEnd | null
  /** What it was made with. */ readonly options: Readonly<JointOptions>

  constructor(kind: JointKind, a: JointEnd, b: JointEnd | null, options: JointOptions = {}) {
    this.kind = kind
    this.a = a
    this.b = b
    this.options = options
    if (a === b) throw new RangeError('A joint connects two different bodies.')
    for (const tuning of OPTIONS) if (options[tuning] != null) refuse(kind, tuning)
    required(kind, b, options)
    this._motor = options.motor ?? null
  }
  /** The motor of a hinge, a slider, a swing-twist, a six-DOF or a path; `null` lets the joint
   *  move freely. */
  get motor() {
    return this._motor
  }
  set motor(motor: JointMotor | null) {
    if (motor) refuse(this.kind, 'motor')
    this._motor = motor
    this._host?.motor(this)
  }
  /** Whether it broke: pulled past its `breakForce`, or its decorative body left the simulation
   *  asleep. A broken joint holds no more. */
  get broken() {
    return this._broken
  }
  /**
   * Calls `handler` when the joint breaks; a throw is reported, the simulation goes on.
   * @returns A function that removes the handler.
   */
  on(event: 'break', handler: () => void) {
    this.handlers.add(handler)
    return () => void this.handlers.delete(handler)
  }
  /** The simulation broke it: each handler subscribed then told once — one a handler removes
   *  meanwhile too —, what one throws handed to `report` (`tellEach`). */
  _break(report: (error: unknown) => void) {
    if (this._broken) return
    this._broken = true
    tellEach([...this.handlers], undefined, report)
  }
}

const make = (kind: JointKind) => (a: JointEnd, b: JointEnd | null, options?: JointOptions) =>
  new Joint(kind, a, b, options)

/** The `joint` family: two bodies connected, or a body and the world (`b` null). */
export const joint = {
  /** Welds them: they move as one. */
  fixed: make('fixed'),
  /** A ball joint at `anchor`: they turn freely around it. */
  point: make('point'),
  /** A pin at `anchor` along `axis`: a door, a wheel. `limits` in radians. */
  hinge: make('hinge'),
  /** A rail along `axis`: a drawer, a piston. `limits` in metres. */
  slider: make('slider'),
  /** Keeps `anchor` on `a` and `anchorB` on `b` apart by their length, or within `limits`. */
  distance: make('distance'),
  /** A ball joint whose `axis` swings within a cone of half angle `limits.max`. */
  cone: make('cone'),
  /** A shoulder: `axis` swings within a cone of half angle `limits.swing` and twists about
   *  itself between `limits.min` and `max`; its motor drives the twist. */
  swingTwist: make('swingTwist'),
  /** Six axes, each locked, free or limited (`axes`): any joint in between the others. */
  sixDof: make('sixDof'),
  /** `a` runs along a smooth track through `path`, fixed to `b` or the world: a roller coaster. */
  path: make('path'),
  /** A rope from `a` over two wheels (`over`) down to `b`: one rises as the other falls. */
  pulley: make('pulley'),
  /** Two wheels turning together by `ratio`, each about its own pin (`axis`, `axisB`) and held
   *  by its own hinge (the wheel as its `a`); when `ratio` or 1 / `ratio` is whole, their teeth
   *  also keep the phase they were made in. */
  gear: make('gear'),
  /** A pinion `a` turning about `axis` drives a rack `b` along `axisB`, each held by its own
   *  hinge or slider (the body as its `a`), their teeth kept in the phase they were made in. */
  rackAndPinion: make('rackAndPinion'),
}
