import { Vector3 } from '../../world/math/vector3.ts'
import type { Object3D } from '../../world/object/object3d.ts'
import { refuse } from './vehicleRefusals.ts'
import { frozenCopy, VEHICLE_SPECS, type VehicleSpec } from './vehicleSpec.ts'
import { wheelSpecOf, type VehicleWheelsSpec } from './vehicleWheelSpec.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { WHEEL_TYRE_AT, WHEEL_TYRE_WORDS } from './vehicleLayout.ts'

/**
 * What a driver asks of a vehicle: the pedals and the wheel, as the keys of `world.controls`
 * `'vehicle'` set them (`sdk-browser/src/camera/controls/vehicleControls.ts`). The vehicle's own
 * physics — engine, wheels, suspension — answers them; this contract is all the controls know.
 */
export interface VehicleInput {
  /** Accelerator, 0 to 1. */
  throttle: number
  /** Brake pedal, 0 to 1. */
  brake: number
  /** Wheel, −1 full left to 1 full right. */
  steer: number
  /** Whether the handbrake is pulled. */
  handbrake: boolean
  /** The gear a manual gearbox is put in (`gearbox: 'manual'`): 1 and up forward, −1 and down in
   *  reverse, 0 neutral, held to the gearbox's; an automatic one shifts by itself. Left out, the
   *  last one asked stays. @defaultValue 1 */
  gear?: number
  /** How much a manual gearbox's clutch grips, 0 (pressed, open) to 1 (released); an automatic
   *  one works its own. Left out, the last one asked stays. @defaultValue 1 */
  clutch?: number
}

/** Anything `world.controls.vehicle` can drive: it hears the input each time it changes. */
export interface VehicleDriver {
  /** Hears the pedals and the wheel, each time a key changes them, when it starts to be driven,
   *  and all released when it stops being driven. */
  drive(input: Readonly<VehicleInput>): void
}

/** The vehicles of the physics, each on the module's vehicle constraint. */
export type VehicleKind = 'car' | 'motorcycle' | 'tracked'

/** What `vehicle.*` accepts: the wheels, and any number of the machine's own (`VehicleSpec`). */
export interface VehicleOptions extends Partial<VehicleSpec> {
  /**
   * The wheels: meshes, children of the body, each placed at its centre as it rests on flat
   * ground, its axle along the body's x. Its radius and width are read from its bounds. The body
   * faces −z: the forward wheels steer.
   */
  wheels: readonly Object3D[]
}

/** What a wheel tells after the last step (`vehicle.wheelStates`). */
export interface VehicleWheelState {
  /** Whether it touches ground. */ readonly onGround: boolean
  /** How far its spring is pressed in, 0 at full droop to 1 at full bump. */
  readonly compression: number
  /** Its longitudinal slip ratio: 0 rolling, 1 locked; 0 on a tracked vehicle. */
  readonly longitudinalSlip: number
  /** Its slip angle, radians, between where it heads and where it goes; 0 on a tracked vehicle.
   *  @unit radians */
  readonly lateralSlip: number
  /** Its spin, rad/s, positive rolling forward. @unit radiansPerSecond */
  readonly angularVelocity: number
  /** Where it touches the ground, in the world; (0, 0, 0) while it touches none. */
  readonly contactPoint: Vector3
  /** What it rolls on — a mesh, a terrain's collider —; `null` on none, or on a body the page did
   *  not make. */
  readonly contactBody: Object3D | null
  /** The ground's normal where it touches it, in the world; (0, 0, 0) while it touches none. */
  readonly contactNormal: Vector3
  /** The weight its spring presses its tyre on the ground with, N; 0 off the ground.
   *  @unit newtons */
  readonly load: number
  /** How fast its tread slides over the ground along the wheel, m/s: its rim's speed less the
   *  ground's under it, above 0 spinning, below 0 braked or locked; for a track, its sprocket's.
   *  0 off the ground, and asleep. @unit metresPerSecond */
  readonly slideAlong: number
  /** How fast its tread slides over the ground across the wheel, m/s, positive to the wheel's
   *  right; 0 off the ground, and asleep. @unit metresPerSecond */
  readonly slideAcross: number
  /** The rank of the terrain material under it — its index in the height field's `materials` —,
   *  or −1 on any other ground, and off the ground. */
  readonly groundMaterial: number
}
/** A wheel's state as the simulation writes it. */
type WheelState = { -readonly [K in keyof VehicleWheelState]: VehicleWheelState[K] }
/** `tyre` at rest, off the ground: its points set in place. */
function restTyre(tyre: WheelState) {
  tyre.onGround = false
  tyre.compression = tyre.longitudinalSlip = tyre.lateralSlip = tyre.angularVelocity = 0
  tyre.load = tyre.slideAlong = tyre.slideAcross = 0
  tyre.groundMaterial = -1
  tyre.contactPoint.set(0, 0, 0)
  tyre.contactNormal.set(0, 0, 0)
  tyre.contactBody = null
}
/** A tyre at rest, its points its own (`restTyre`, the one list of its rest values). */
const restingWheel = (): WheelState => {
  const tyre = { contactPoint: new Vector3(), contactNormal: new Vector3() } as WheelState
  restTyre(tyre)
  return tyre
}

/** Each of `tyres` read from its words of a step (`WHEEL_TYRE_AT`, `WHEEL_TYRE_WORDS` a wheel;
 *  `floats` the same words): the body a wheel touches the mesh `meshOf` names. */
function readTyres(
  tyres: WheelState[],
  words: Uint32Array,
  floats: Float32Array,
  meshOf: (id: number) => Object3D | null,
) {
  for (let i = 0; i < tyres.length; i++) {
    const tyre = tyres[i],
      t = i * WHEEL_TYRE_WORDS
    tyre.onGround = floats[t + WHEEL_TYRE_AT.onGround] === 1
    tyre.compression = floats[t + WHEEL_TYRE_AT.compression]
    tyre.longitudinalSlip = floats[t + WHEEL_TYRE_AT.longitudinalSlip]
    tyre.lateralSlip = floats[t + WHEEL_TYRE_AT.lateralSlip]
    tyre.angularVelocity = floats[t + WHEEL_TYRE_AT.angularVelocity]
    const p = t + WHEEL_TYRE_AT.contactPoint
    tyre.contactPoint.set(floats[p], floats[p + 1], floats[p + 2])
    // An engine id is a whole word, never read as a float.
    const body = words[t + WHEEL_TYRE_AT.contactBody]
    tyre.contactBody = body === NO_INDEX ? null : meshOf(body)
    const n = t + WHEEL_TYRE_AT.normalX
    tyre.contactNormal.set(floats[n], floats[n + 1], floats[n + 2])
    tyre.load = floats[t + WHEEL_TYRE_AT.load]
    tyre.slideAlong = floats[t + WHEEL_TYRE_AT.slideAlong]
    tyre.slideAcross = floats[t + WHEEL_TYRE_AT.slideAcross]
    tyre.groundMaterial = floats[t + WHEEL_TYRE_AT.groundMaterial]
  }
}

/** The wheel fields whose change makes the vehicle again (`VehicleSpec`): its wheels' sizes, travel
 *  and axis of travel, which shape its body's running gear. */
const REBUILT = ['suspensionTravel', 'suspensionDirection', 'wheelRadius', 'wheelWidth'] as const
/** The spec's fields the page alone reads, which write no word to the physics (`VehicleSpec.marks`). */
const PAGE_ONLY: ReadonlySet<string> = new Set(['marks'])
/** `options` over `base`, frozen, each of the page's lists and objects a frozen copy
 *  (`frozenCopy`), once a `set`: a page changing its own after they were checked (`refuse`) changes
 *  nothing of the spec — its `gears` lengthened past the gearbox's, a curve's points out of order,
 *  a differential's wheel past the last, a marks' contact width of 0 the marks divide by. `base`,
 *  a machine of `VEHICLE_SPECS` or a spec made here, is frozen whole already. */
function specOf(base: Readonly<VehicleSpec>, options: Partial<VehicleSpec>): Readonly<VehicleSpec> {
  return Object.freeze({ ...base, ...frozenCopy(options) })
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
/** Whether the vehicle of `count` wheels whose spec goes from `before` to `after` is made again:
 *  a wheel's `REBUILT` field, or a track's sprocket, changed. */
function rebuilds(before: VehicleSpec, after: VehicleSpec, count: number) {
  if (!same(before.sprockets, after.sprockets)) return true
  const wheel = (spec: VehicleSpec, i: number, name: keyof VehicleWheelsSpec) =>
    wheelSpecOf(spec, i)[name]
  for (let i = 0; i < count; i++)
    if (REBUILT.some((name) => !same(wheel(before, i, name), wheel(after, i, name)))) return true
  return false
}

/** `value` held to `[min, max]`, a non-finite one read as 0. */
const clampFinite = (value: number, min: number, max: number) =>
  clamp(Number.isFinite(value) ? value : 0, min, max)

/**
 * A vehicle: a body carried on wheels by the module's vehicle constraint, with its engine, gearbox,
 * differentials, suspension and anti-roll bars, made by `vehicle.*` and added to the simulation
 * by `world.physics.add`. It is a `VehicleDriver`: `world.controls.vehicle = car` drives it.
 */
export class Vehicle implements VehicleDriver {
  private readonly _input: Required<VehicleInput> = {
    ...{ throttle: 0, brake: 0, steer: 0, handbrake: false },
    ...{ gear: 1, clutch: 1 },
  }
  /** The world simulating this vehicle, set while it does: told when the input changes, and when
   *  the spec does — `rebuild` when it makes the vehicle again (`vehicle.set`); `meshOf` names the
   *  mesh of an engine id's body, `moves` says whether that body moves — dynamic or kinematic —,
   *  a cooked one too, which no mesh names. */
  _host: {
    drive(vehicle: Vehicle): void
    tune(vehicle: Vehicle, rebuild: boolean): void
    meshOf(id: number): Object3D | null
    moves(id: number): boolean
  } | null = null
  /** The vehicle's id in the simulation (slot and generation), -1 outside one. */ _id = -1
  private _speed = 0
  private _rpm = 0
  private _gear = 0

  /** What the vehicle is. */ readonly kind: VehicleKind
  /** The body the wheels carry. */ readonly body: Object3D
  /** The wheels, children of the body. */ readonly wheels: readonly Object3D[]
  private _spec: Readonly<VehicleSpec>
  /** Each wheel's state after the last step, in the order of `wheels`. */
  private readonly _tyres: WheelState[]
  /** The last step's tyre words (`_noteTyres`), read into `_tyres` once `wheelStates` is read
   *  after them: a page that never reads a wheel's state pays one copy a step, never its reading. */
  private readonly _tyreWords: Uint32Array
  private readonly _tyreFloats: Float32Array
  private _tyresOwed = false

  constructor(kind: VehicleKind, body: Object3D, options: VehicleOptions) {
    const { wheels, ...spec } = options
    this.kind = kind
    this.body = body
    this.wheels = [...wheels]
    this._spec = specOf(VEHICLE_SPECS[kind], spec)
    refuse(this, spec)
    this._tyres = this.wheels.map(restingWheel)
    this._tyreWords = new Uint32Array(this.wheels.length * WHEEL_TYRE_WORDS)
    this._tyreFloats = new Float32Array(this._tyreWords.buffer)
  }
  /** The machine: the kind's own (`VEHICLE_SPECS`), with the options over it, and every `set`
   *  since. */
  get spec(): Readonly<VehicleSpec> {
    return this._spec
  }
  /**
   * Sets `options` over the machine, refused as `vehicle.*` refuses them (`RangeError`, the
   * vehicle unchanged). Driving, the vehicle takes them in place at the next tick — its engine
   * turning on, its gear and its wheels' spin kept —, all of one tick in one; a wheel's size,
   * travel or axis of travel, or a track's sprocket, makes it again (its engine at idle, in
   * neutral, its wheels still).
   */
  set(options: Partial<VehicleSpec>) {
    const before = this._spec
    const spec = specOf(before, options)
    refuse({ kind: this.kind, body: this.body, wheels: this.wheels, spec }, options)
    this._spec = spec
    // A set of `PAGE_ONLY` fields alone writes no word to the physics. Any other set is sent, an
    // empty one too (a tune that changes nothing).
    const names = Object.keys(options)
    if (names.length === 0 || names.some((name) => !PAGE_ONLY.has(name)))
      this._host?.tune(this, rebuilds(before, spec, this.wheels.length))
  }
  /** A scale on every tyre's grip (`VehicleSpec.grip`), 0 and up: set while driving, the vehicle
   *  drives on (`v.grip = 0.7` in the rain). @defaultValue 1 */
  get grip() {
    return this._spec.grip
  }
  set grip(value: number) {
    this.set({ grip: value })
  }
  /** Each wheel's state after the last step, in the order of `wheels`: at rest outside a
   *  simulation. */
  get wheelStates(): readonly VehicleWheelState[] {
    if (this._tyresOwed && this._host) {
      readTyres(this._tyres, this._tyreWords, this._tyreFloats, this._host.meshOf)
      this._tyresOwed = false
    }
    return this._tyres
  }
  /** The pedals, the wheel and the gear it hears now. */
  get input(): Readonly<Required<VehicleInput>> {
    return this._input
  }
  /** Metres per second forward after the last step, negative backward. */
  get speed() {
    return this._speed
  }
  /** The engine's revolutions per minute after the last step. */
  get rpm() {
    return this._rpm
  }
  /** The gear after the last step: 1 and up forward, −1 reverse, 0 neutral. */
  get gear() {
    return this._gear
  }
  drive(input: Readonly<VehicleInput>) {
    const next = this._input
    next.throttle = clampFinite(input.throttle, 0, 1)
    next.brake = clampFinite(input.brake, 0, 1)
    next.steer = clampFinite(input.steer, -1, 1)
    next.handbrake = !!input.handbrake
    const { gears, reverseGears } = this.spec
    if (input.gear !== undefined)
      next.gear = Math.trunc(clampFinite(input.gear, -(reverseGears?.length ?? 1), gears.length))
    if (input.clutch !== undefined) next.clutch = clampFinite(input.clutch, 0, 1)
    this._host?.drive(this)
  }
  /** The simulation's state after a step. */
  _state(speed: number, rpm: number, gear: number) {
    this._speed = speed
    this._rpm = rpm
    this._gear = gear
  }
  /** The simulation's tyres after a step: each wheel's words from word `first` of `words`
   *  (`WHEEL_TYRE_AT`), read when `wheelStates` is. */
  _noteTyres(words: Uint32Array, first: number) {
    this._tyreWords.set(words.subarray(first, first + this._tyreWords.length))
    this._tyresOwed = true
  }
  /** Out of the simulation: still, every wheel off the ground. */
  _rest() {
    this._state(0, 0, 0)
    this._tyresOwed = false
    for (const tyre of this._tyres) restTyre(tyre)
  }
}

const make = (kind: VehicleKind) => (body: Object3D, options: VehicleOptions) =>
  new Vehicle(kind, body, options)

/** The `vehicle` family: a body and its wheels, driven by `world.controls` `'vehicle'`. */
export const vehicle = {
  /** Three wheels or more on two axles or more, the forward ones steered, `drive` driven. */
  car: make('car'),
  /** Two wheels, the forward one steered, the rear one driven; it keeps itself upright. */
  motorcycle: make('motorcycle'),
  /** Wheels on two tracks, left and right, each driven by its rearmost wheel; it steers by
   *  slowing one track, and turns on the spot at a standstill. */
  tracked: make('tracked'),
}
