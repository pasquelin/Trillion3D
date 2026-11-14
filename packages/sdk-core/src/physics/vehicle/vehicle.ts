import type { Object3D } from '../../world/object/object3d.ts'
import { refuse } from './vehicleRefusals.ts'
import { VEHICLE_SPECS, type VehicleSpec } from './vehicleSpec.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'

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
  /** The world simulating this vehicle, set while it does: told when the input changes. */
  _host: { drive(vehicle: Vehicle): void } | null = null
  /** The vehicle's id in the simulation (slot and generation), -1 outside one. */ _id = -1
  private _speed = 0
  private _rpm = 0
  private _gear = 0

  /** What the vehicle is. */ readonly kind: VehicleKind
  /** The body the wheels carry. */ readonly body: Object3D
  /** The wheels, children of the body. */ readonly wheels: readonly Object3D[]
  /** The machine: the kind's own (`VEHICLE_SPECS`), with the options over it. */
  readonly spec: Readonly<VehicleSpec>

  constructor(kind: VehicleKind, body: Object3D, options: VehicleOptions) {
    const { wheels, ...spec } = options
    this.kind = kind
    this.body = body
    this.wheels = [...wheels]
    this.spec = Object.freeze({ ...VEHICLE_SPECS[kind], ...spec })
    refuse(this, spec)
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
