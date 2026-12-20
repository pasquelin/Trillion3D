import { Vector3 } from '../world/math/vector3.ts'
import { listen } from '../world/observed.ts'
import { createListeners, type Listeners } from '../runtime/listeners.ts'
import type { Object3D } from '../world/object/object3d.ts'
import type { XYZLike } from '../world/math/likes.ts'
import type { CollisionOptions } from './collisionChannels.ts'
import { ANGULAR_DAMPING, LINEAR_DAMPING } from './layout.ts'
import type { PhysicsBodyOptions, PhysicsOption, PhysicsShape, PhysicsType } from './options.ts'
import { MATTER_SHARE_RULES } from '../contracts/matterShares.ts'
import { settingFits } from '../contracts/settingRules.ts'
import { SOFT_DAMPING, softOf, type SoftBodyType, type SoftSettings } from './soft/soft.ts'
import { bodyInstanceOf } from './bodyInstance.ts'
import { checkedShape } from './shapeTypes.ts'
import { assertFinite, assertFiniteXyz, holdPush } from './pushes.ts'
import {
  checkHeightFieldBounds,
  type HeightFieldRegion,
  type HeightFieldWritten,
} from './heightFieldRegion.ts'

/** `value` as a body's share `name` of what a tyre leaves (`PhysicsBodyOptions.rubber`, `print`):
 *  unset, or a number from 0 to 1 (`MATTER_SHARE_RULES`), else refused with a `RangeError`. */
function checkedShare(name: keyof typeof MATTER_SHARE_RULES, value: number | undefined) {
  if (value !== undefined && !settingFits(MATTER_SHARE_RULES[name], value))
    throw new RangeError(`A body's ${name} is a number from 0 to 1: ${String(value)}.`)
  return value
}

/** What a contact hands its listeners: the other object, the impulse and where it touched. */
export interface ContactEvent {
  /** The object touched, the camera when the character touched it; `null` once it has left the
   *  scene. */
  other: Object3D | null
  /** N·s: the normal impulse of the pair's contact points, estimated before the solver runs from
   *  the bodies' velocities, masses and inertias (a soft body's side: its mean velocity, and the
   *  mass of its vertices that touched); 0 on `leave`, and for a pair that passes through each
   *  other — a sensor and what it senses, two bodies whose channels overlap. */
  impulse: number
  /** The contact point, world frame (a soft body's: the mean of its vertices that touched, its
   *  centre for a sensor); the origin on `leave`. */
  point: { x: number; y: number; z: number }
  /** The fixed step it happened at, counted from the simulation's start as `world.physics.onStep`
   *  counts them: the step that found it, a tick's events told in step order; a `leave` told
   *  because a body left the simulation, the step the world was sent to then. */
  step: number
}
/** The events a body reports: first touch with an impulse (`contact`) — a real touch, never a pair
 *  that passes through each other: a sensor, or channels that `overlap` —, and touch or overlap
 *  begun or ended (`enter`, `leave`). */
export type ContactEventName = 'contact' | 'enter' | 'leave'

/** How a handler listens (`ObjectPhysics.on`). */
export interface ContactListenOptions {
  /** N·s: the least impulse of a `contact` it is told, a lighter one made into no event for it —
   *  none at all where every `contact` handler of the body asks more: a knock's sound heard only
   *  past a blow costs nothing below it. A finite number of 0 or more; `enter` and `leave` ignore
   *  it. @defaultValue 0 */
  leastImpulse?: number
}

/** The world's side of a body: what a write on `obj.physics` asks of the simulation. */
export interface PhysicsHost {
  /** A setting the body was created with changed: it is created again. */
  rebuild(body: ObjectPhysics): void
  /** The page took the body off its node, or gave the node another: the node stands where the body
   *  last was from now on, before the page moves it. */
  left?(body: ObjectPhysics): void
  /** Friction, restitution or gravity scale changed. */
  tune(body: ObjectPhysics): void
  /** The velocity was written. */
  velocity(body: ObjectPhysics): void
  /** An impulse was applied. */
  impulse(body: ObjectPhysics, x: number, y: number, z: number): void
  /** The angular velocity was written. */
  angularVelocity(body: ObjectPhysics): void
  /** A force was applied through `point`, or the centre of mass (`null`): the host keeps the
   *  numbers, the page may write its vectors again. */
  force(body: ObjectPhysics, force: XYZLike, point: XYZLike | null): void
  /** A torque was applied, kept as a force is. */
  torque(body: ObjectPhysics, torque: XYZLike): void
  /** The body was woken. */
  wake(body: ObjectPhysics): void
  /** A flag of the body changed (contact events wanted, continuous collision): its flags are sent again. */
  flagged(body: ObjectPhysics): void
  /** A region of its height field was written (`writeHeightField`): it is sent again. */
  heightField?(body: ObjectPhysics, what: HeightFieldWritten, region: HeightFieldRegion): void
}

/**
 * The physics of one object, as `obj.physics` holds it once set: a live record of what the body is
 * and does. Writes reach the simulation at the next step; `velocity` reads what the last step left.
 */
export class ObjectPhysics {
  /** How the body moves, or the soft body it is; set `obj.physics` again to change it. */
  readonly type: PhysicsType | SoftBodyType
  /** A soft body's settings, every default filled; `null` for a rigid body. */
  readonly soft: Readonly<SoftSettings> | null
  /** The declared shape, when one was. */ readonly shape?: PhysicsShape
  /** Whether the body only reports contacts. */ readonly sensor: boolean
  /** What the body is to the others, when it declares it (`PhysicsBodyOptions.collision`). */
  readonly collision?: Readonly<CollisionOptions>
  /** Whether the body is decorative debris. */ readonly decorative: boolean
  /** The share of its speed lost per second by itself, linear and angular (`dv/dt = −c·v`); a
   *  soft body that declares none, `SOFT_DAMPING`. */
  readonly damping: { readonly linear: number; readonly angular: number }
  /** Fastest the body spins, rad/s (`PhysicsBodyOptions.maxAngularVelocity`). */
  readonly maxAngularVelocity: number
  /** A dynamic body's centre of mass moved off its shape's, metres in the object's frame before
   *  its scale (`PhysicsBodyOptions.centerOfMassOffset`). */
  readonly centerOfMassOffset: readonly [number, number, number]
  /** A dynamic body's inertia scaled along the object's axes (`PhysicsBodyOptions.inertiaScale`). */
  readonly inertiaScale: readonly [number, number, number]
  /** Whether a dynamic body was made awake (`PhysicsBodyOptions.startAwake`). */
  readonly startAwake: boolean
  private readonly _velocity = new Vector3()
  private readonly _spin = new Vector3()
  private _asleep = false
  /** The tick the velocity was last read from. */
  private _seen = 0
  private _ccd: boolean
  private _mass: number | undefined
  private _gravityScale: number
  private _friction: number | undefined
  private _restitution: number | undefined
  private _rubber: number | undefined
  private _print: number | undefined
  private readonly handlers = new Map<ContactEventName, Listeners<[ContactEvent]>>()
  /** The handlers held, every event: what `listens` reads. */ private handled = 0
  /** The least impulse of each `contact` handler that asked one (`ContactListenOptions`), by the
   *  handler held for it. */
  private readonly leasts = new Map<(event: ContactEvent) => void, number>()
  /** N·s: the least impulse a `contact` is made into an event at — the least its handlers ask, 0
   *  while one asks none (`leastImpulse`): what the page reads of each contact record before it
   *  builds an event of it (`sdk-browser/src/physics/contacts/contacts.ts`), a lighter one
   *  allocating nothing; the simulation reports every contact all the same. */
  _contactLeast = 0
  /** The world simulating this body, set while it does. */ _host: PhysicsHost | null = null
  /** The body's slot in the simulation, -1 outside one. */ _index = -1
  /** Where its world keeps its bodies' last step, by slot (flat arrays written by the
   *  thousand), while simulated. */
  _state: {
    /** 1 where the body sleeps. */ asleep: Uint8Array
    /** Six numbers per slot: the linear velocity, then the angular one. */ velocity: Float32Array
    /** The tick that last wrote each slot, from 1. */ stamp: Uint32Array
  } | null = null
  /** A soft body's vertices as the last tick left them, `x, y, z` per geometry vertex in the
   *  geometry's own frame; `null` for a rigid body and until its first tick. */
  vertices: Float32Array | null = null

  constructor(option: PhysicsOption) {
    this.soft = softOf(option)
    const o = (typeof option === 'string' ? { type: option } : option) as PhysicsBodyOptions
    this.type = this.soft?.type ?? o.type ?? 'dynamic'
    this.shape = checkedShape(o.shape)
    this.sensor = o.sensor ?? false
    this.collision = o.collision
    this._ccd = o.ccd ?? false
    this.decorative = o.decorative ?? false
    const still = this.soft ? SOFT_DAMPING : LINEAR_DAMPING
    const { linear = still, angular = ANGULAR_DAMPING } = o.damping ?? {}
    if (!(linear >= 0 && angular >= 0))
      throw new RangeError(`A body's damping is 0 and up: ${linear} linear, ${angular} angular.`)
    this.damping = { linear, angular }
    const instance = bodyInstanceOf(o)
    this.maxAngularVelocity = instance.maxAngularVelocity
    this.centerOfMassOffset = instance.centerOfMassOffset
    this.inertiaScale = instance.inertiaScale
    this.startAwake = instance.startAwake
    this._mass = o.mass
    this._gravityScale = o.gravityScale ?? 1
    this._friction = o.friction
    this._restitution = o.restitution
    this._rubber = checkedShare('rubber', o.rubber)
    this._print = checkedShare('print', o.print)
    listen(this._velocity, () => {
      assertFiniteXyz('velocity', this._velocity)
      this._host?.velocity(this)
    })
    listen(this._spin, () => {
      assertFiniteXyz('angularVelocity', this._spin)
      this._host?.angularVelocity(this)
    })
  }
  /** Linear velocity, m/s, as the last step left it; write it to launch the body (`RangeError`
   *  on a component not finite, as every push of the body). */
  get velocity(): Vector3 {
    this.read()
    return this._velocity
  }
  /** Angular velocity, rad/s about the world axes through its centre of mass, as the last step
   *  left it; write it to spin the body, or zero to stop it (a body placed again keeps its spin). */
  get angularVelocity(): Vector3 {
    this.read()
    return this._spin
  }
  /** Reads both velocities from the world's arrays when a step wrote them since their last read. */
  private read() {
    const state = this._state,
      i = this._index
    if (!state || state.stamp[i] === this._seen) return
    this._seen = state.stamp[i]
    const linear = this._velocity.elements,
      angular = this._spin.elements
    for (let k = 0; k < 3; k++) {
      linear[k] = state.velocity[i * 6 + k]
      angular[k] = state.velocity[i * 6 + 3 + k]
    }
  }
  /** Whether the body sleeps: at rest, and simulated no more until something wakes it. */
  get asleep() {
    return this._state ? this._state.asleep[this._index] === 1 : this._asleep
  }
  /** Simulated by `host` in slot `index`, its last step kept in `state`. */
  _attach(host: PhysicsHost, index: number, state: NonNullable<ObjectPhysics['_state']>) {
    this._host = host
    this._index = index
    this._state = state
    this._seen = state.stamp[index]
  }
  /** Out of the simulation: the last step read is kept. */
  _detach() {
    this._asleep = this.asleep
    this.read()
    this._host = this._state = null
    this._index = -1
  }
  /** Whether continuous collision is on: a moving body does not tunnel through thin shapes. */
  get ccd() {
    return this._ccd
  }
  set ccd(on: boolean) {
    if (on === this._ccd) return
    if (this.soft)
      throw new RangeError('A soft body has no continuous collision (its vertices do not turn).')
    this._ccd = on
    this._host?.flagged(this)
  }
  /** Mass in kilograms; `undefined` takes the material's density times the volume. */
  get mass() {
    return this._mass
  }
  set mass(kg: number | undefined) {
    this._mass = kg
    this._host?.rebuild(this)
  }
  /** Multiplies the world's gravity for this body. @defaultValue 1 */
  get gravityScale() {
    return this._gravityScale
  }
  set gravityScale(scale: number) {
    this._gravityScale = scale
    this._host?.tune(this)
  }
  /** Friction override; `undefined` takes the material's. */
  get friction() {
    return this._friction
  }
  set friction(value: number | undefined) {
    this._friction = value
    this._host?.tune(this)
  }
  /** Restitution override; `undefined` takes the material's. */
  get restitution() {
    return this._restitution
  }
  set restitution(value: number | undefined) {
    this._restitution = value
    this._host?.tune(this)
  }
  /** Rubber override, the share of a sliding tyre's rubber the body keeps (the tyre marks), 0 to
   *  1; `undefined` takes the material's. The next step's marks read it: no command is sent. */
  get rubber() {
    return this._rubber
  }
  set rubber(value: number | undefined) {
    this._rubber = checkedShare('rubber', value)
  }
  /** Print override, the share of print a loaded tyre or track presses into the body, 0 to 1;
   *  `undefined` takes the material's. The next step's marks read it: no command is sent. */
  get print() {
    return this._print
  }
  set print(value: number | undefined) {
    this._print = checkedShare('print', value)
  }
  /** Pushes the body at once, an impulse in N·s through its centre of mass; wakes it. One pushed
   *  before its world makes the body is given to it as it does (`holdPush`). */
  applyImpulse(x: number | { x: number; y: number; z: number }, y = 0, z = 0): void {
    if (typeof x !== 'number') return this.applyImpulse(x.x, x.y, x.z)
    assertFinite('impulse', x, y, z)
    if (this._host) this._host.impulse(this, x, y, z)
    else holdPush(this, x, y, z)
  }
  /**
   * Pushes the body with a force in N, world frame, through world `point` — which turns it too — or
   * its centre of mass; wakes it. It acts over the simulated time of the frame that sends it, as
   * the impulse `force × seconds` before that frame's steps: a force that lasts is applied each
   * frame, and gives the same push at any frame rate.
   * @example plane.physics.applyForce(thrust, wingTip)
   */
  applyForce(force: XYZLike, point?: XYZLike) {
    assertFiniteXyz('force', force)
    if (point) assertFiniteXyz('force point', point)
    this._host?.force(this, force, point ?? null)
  }
  /** Turns the body with a torque in N·m about the world axes, over its frame as `applyForce`. */
  applyTorque(torque: XYZLike) {
    assertFiniteXyz('torque', torque)
    this._host?.torque(this, torque)
  }
  /** Wakes the body, asleep or not. */
  wake() {
    this._host?.wake(this)
  }
  /**
   * Sends `region` of its height field again (`PhysicsHeightField`), read from `shape.heights` or
   * `shape.quadMaterials` as they hold when the next frame sends it: the page writes the arrays,
   * then names what it wrote. The regions of one kind a frame writes that overlap or touch go as
   * one, the least that covers them, those apart apart: a field written in many pieces sends its
   * ground once, two dabs far apart two dabs. The call reads no value: its values are checked
   * once, as the frame reads and sends them — a region holding a height not finite or a rank of no
   * material then is not sent, but refused, `world.physics.error` a `PHYSICS_FAILED` naming the
   * node. The bodies over it wake, those raised ground would bury lifted. Refuses at once a body
   * of another shape, and a region outside the field or not of whole numbers.
   * @example ground.physics.writeHeightField('heights', { x: 4, z: 4, width: 3, depth: 3 })
   */
  writeHeightField(what: HeightFieldWritten, region: HeightFieldRegion) {
    if (this.shape?.type !== 'heightField')
      throw new TypeError('Only a height field body writes a region of its height field.')
    checkHeightFieldBounds(this.shape, what, region)
    this._host?.heightField?.(this, what, region)
  }
  /**
   * Calls `handler` on a contact event of this body; a throw is reported, the simulation goes on.
   * A `contact` handler may ask a least impulse (`ContactListenOptions.leastImpulse`): it is told
   * none lighter, and none is made where no handler takes it.
   * @returns A function that removes the handler.
   * @throws RangeError naming `leastImpulse` when it is not a finite number of 0 or more.
   * @example box.physics.on('contact', (e) => console.log(e.impulse), { leastImpulse: 50 });
   */
  on(
    event: ContactEventName,
    handler: (event: ContactEvent) => void,
    options?: ContactListenOptions,
  ) {
    const least = event === 'contact' ? (options?.leastImpulse ?? 0) : 0
    if (!(Number.isFinite(least) && least >= 0))
      throw new RangeError(`leastImpulse is a finite number of 0 or more: ${String(least)}.`)
    const held =
      least > 0
        ? (told: ContactEvent) => {
            if (told.impulse >= least) handler(told)
          }
        : handler
    const wanted = this.listens
    let set = this.handlers.get(event)
    if (!set) this.handlers.set(event, (set = createListeners<[ContactEvent]>()))
    this.handled -= set.size
    set.subscribe(held)
    this.handled += set.size
    if (least > 0) this.leasts.set(held, least)
    this.contactLeastNow()
    if (!wanted) this._host?.flagged(this)
    return () => {
      this.handled -= set.size
      set.unsubscribe(held)
      this.handled += set.size
      this.leasts.delete(held)
      this.contactLeastNow()
      if (!this.listens) this._host?.flagged(this)
    }
  }
  /** `_contactLeast` read again from the `contact` handlers held. */
  private contactLeastNow() {
    const all = this.handlers.get('contact')?.size ?? 0
    let least = Infinity
    for (const each of this.leasts.values()) least = Math.min(least, each)
    this._contactLeast = all > this.leasts.size || least === Infinity ? 0 : least
  }
  /** Whether any contact handler is set. */
  get listens() {
    return this.handled > 0
  }
  /** Whether a handler of `name` is set: a name none listens to is made into no event. */
  _hears(name: ContactEventName) {
    return (this.handlers.get(name)?.size ?? 0) > 0
  }
  /** Hands an event to each of this body's handlers, what one throws to `report` (`tell`). */
  _emit(name: ContactEventName, event: ContactEvent, report: (error: unknown) => void) {
    this.handlers.get(name)?.tell(report, event)
  }
}

/** The body `node` holds — its `physics` an `ObjectPhysics`, which a mesh's or a group's accessor
 *  makes of what is set —, `null` for none: a page's own data under that name on a node of none (a
 *  light, a bare node, a model) is no body. */
export const bodyOfNode = (node: object): ObjectPhysics | null => {
  const physics = (node as { physics?: unknown }).physics
  return physics instanceof ObjectPhysics ? physics : null
}
