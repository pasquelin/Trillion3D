import assert from 'node:assert/strict'
import { HALF_PI, TAU } from '../../../../math/src/constants.ts'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { box, cylinder } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { jointRig, type Rig } from '../joint/joints.fixture.ts'
import {
  vehicle,
  type Vehicle,
  type VehicleInput,
  type VehicleKind,
  type VehicleOptions,
} from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import {
  VEHICLE_MASSES,
  VEHICLE_SPECS,
} from '../../../../sdk-core/src/physics/vehicle/vehicleSpec.ts'

/** Each kind's body — size, mass, wheels `[x, y, z]` from its centre, wheel radius and width —
 *  drawn from the machines of `VEHICLE_SPECS`. */
export const MACHINES: Record<
  VehicleKind,
  {
    size: [number, number, number]
    mass: number
    wheels: number[][]
    radius: number
    width: number
  }
> = {
  car: {
    size: [1.8, 0.5, 4.4],
    mass: VEHICLE_MASSES.car,
    wheels: [-1, 1].flatMap((z) => [-0.8, 0.8].map((x) => [x, -0.3, z * 1.33])),
    radius: 0.33,
    width: 0.25,
  },
  motorcycle: {
    size: [0.4, 0.6, 1.5],
    mass: VEHICLE_MASSES.motorcycle,
    wheels: [-0.75, 0.75].map((z) => [0, -0.35, z]),
    radius: 0.31,
    width: 0.12,
  },
  tracked: {
    size: [3.4, 1, 6.4],
    mass: VEHICLE_MASSES.tracked,
    wheels: [-2.4, -1.2, 0, 1.2, 2.4].flatMap((z) => [-1.5, 1.5].map((x) => [x, -0.6, z])),
    radius: 0.4,
    width: 0.6,
  },
}

/** The released pedals and wheel. */
export const RELEASED: VehicleInput = { throttle: 0, brake: 0, steer: 0, handbrake: false }

/** The throttle free of the driven tyres' grip (`tractionLimit`, `vehicleSpec.ts` DRIVING): for
 *  a test of the engine, the gearbox or a tyre's own slip, which the limit would hold under the
 *  grip — the drive as fast as the engine turns the wheels, spinning them past it. */
export const UNLIMITED: Partial<VehicleOptions> = { tractionLimit: null }

/** Nothing of the drive's own beyond the module's controller slowing a vehicle or holding its
 *  throttle (`vehicleSpec.ts` DRIVING): no engine braking — which at a part throttle takes back
 *  most of what the engine gives —, rolling resistance nor air drag, the throttle free of the
 *  tyres' grip. For a law read at the speed a part throttle holds, written before them. */
export const UNAIDED: Partial<VehicleOptions> = {
  ...UNLIMITED,
  engineBraking: 0,
  rollingResistance: 0,
  airDrag: 0,
}

/**
 * The meshes of a vehicle of `kind` as its machine is made (`MACHINES`): its body, of no physics
 * yet, its wheels on it, and how high its centre rests above the ground its wheels stand on.
 */
export function machineOf(kind: VehicleKind) {
  const machine = MACHINES[kind]
  const body = new Mesh(box(...machine.size), new Material('meshStandard'))
  const wheels = machine.wheels.map((at) => wheelOn(body, at, machine.radius, machine.width))
  return { body, wheels, machine, height: machine.radius - machine.wheels[0][1] }
}

/** A wheel of `radius` and `width` added to `body` at `at` from its centre, its axle across it. */
export function wheelOn(body: Mesh, at: readonly number[], radius: number, width: number) {
  const wheel = new Mesh(cylinder(radius, radius, width), new Material('meshStandard'))
  wheel.position.set(at[0], at[1], at[2])
  wheel.rotation.z = HALF_PI
  body.add(wheel)
  return wheel
}

/**
 * A vehicle of `kind` on `rig`, facing −z, its body placed at `x, z` resting on its wheels on
 * flat ground at `y`. `options` goes over its spec.
 */
export function placeVehicle(
  rig: Rig,
  kind: VehicleKind,
  options: Partial<VehicleOptions> = {},
  [x, y, z] = [0, 0, 0],
) {
  const { body, wheels, machine, height } = machineOf(kind)
  body.physics = { mass: machine.mass }
  body.position.set(x, y + height, z)
  rig.scene.add(body)
  const driven = vehicle[kind](body, { wheels, ...options })
  rig.driven.add(driven)
  return { body, wheels, machine, vehicle: driven }
}

/** A machine none of `MACHINES` is: its body's size and mass, and its wheels
 *  `[x, y, z, radius, width]` from its centre. */
export interface Machine {
  size: [number, number, number]
  mass: number
  wheels: readonly (readonly [number, number, number, number, number])[]
}

/** An axle of a machine's at `z`, a metre to either side, `height` from its body's centre, its
 *  tyres of `radius` and `width` (`Machine.wheels`). */
export const axle = (z: number, height: number, radius: number, width: number) =>
  [-1, 1].map((x) => [x, height, z, radius, width] as const)
/** A 4×2 rigid truck of 18 t laden, on 315/80 R22.5 tyres, 0.52 m rolling (the size's standard
 *  dimensions), its wheelbase 4.8 m, singles in front and twin tyres at the driven rear. */
export const TRUCK: Machine = {
  size: [2.5, 1.2, 7],
  mass: 18000,
  wheels: [...axle(-2.4, -0.9, 0.52, 0.32), ...axle(2.4, -0.9, 0.52, 0.62)],
}

/**
 * A car of `machine` on `rig`, facing −z, its body placed at `x, z` resting on its first wheel's
 * radius on flat ground at `y`. `options` goes over its spec.
 */
export function placeMachine(
  rig: Rig,
  machine: Machine,
  options: Partial<VehicleOptions> = {},
  [x, y, z] = [0, 0, 0],
) {
  const body = new Mesh(box(...machine.size), new Material('meshStandard'))
  const wheels = machine.wheels.map(([at, height, along, radius, width]) =>
    wheelOn(body, [at, height, along], radius, width),
  )
  const [, height, , radius] = machine.wheels[0]
  body.physics = { mass: machine.mass }
  body.position.set(x, y + radius - height, z)
  rig.scene.add(body)
  const driven = vehicle.car(body, { wheels, ...options })
  rig.driven.add(driven)
  return { body, wheels, vehicle: driven }
}

/** `body`'s roll about its forward axis after `rig`'s last step, radians: its right side's rise. */
export function rollOf(rig: Rig, body: Mesh) {
  const [x, y, z, w] = rig.turn(body)
  return Math.asin(2 * (x * y + w * z))
}

/** A rig on flat stone 2 km wide, its top at 0, stepped in fixed steps of `step` seconds. */
export async function flatRig(step = PHYSICS_STEP) {
  const rig = await jointRig(undefined, step)
  const ground = new Mesh(box(2000, 1, 2000), new Material('meshStandard', { physics: 'stone' }))
  ground.position.set(0, -0.5, 0)
  ground.physics = 'static'
  rig.scene.add(ground)
  return rig
}

/** A rig on stone sloping down toward −z by `slope` radians (up it below 0), a `kind` of
 *  `options` set on it at the middle, facing −z, left to settle `settle` steps. */
export async function slopeRig(
  slope: number,
  options: Partial<VehicleOptions> = {},
  kind: VehicleKind = 'car',
  settle = 60,
) {
  const rig = await jointRig()
  const ground = new Mesh(box(400, 1, 400), new Material('meshStandard', { physics: 'stone' }))
  ground.position.set(0, -0.5, 0)
  ground.rotation.x = -slope
  ground.physics = 'static'
  rig.scene.add(ground)
  const placed = placeVehicle(rig, kind, options, [0, 0.3, 0])
  placed.body.rotation.x = -slope
  if (settle) rig.run(settle)
  return { rig, ...placed }
}

/** `rig`'s `car` driven with `input` for `seconds`. */
export function driveOn(
  rig: Rig,
  car: ReturnType<typeof placeVehicle>,
  input: Partial<VehicleInput>,
  seconds: number,
) {
  car.vehicle.drive({ ...RELEASED, ...input })
  rig.run(Math.round(seconds * 60))
}

/** The angle from `a` to `b`, radians, in (−π, π]. */
export const turnOf = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))

/**
 * A rig on flat stone 2 km wide, with one vehicle of `kind` resting on its wheels at the middle,
 * facing −z. `options` goes over its spec.
 */
export async function vehicleRig(kind: VehicleKind, options: Partial<VehicleOptions> = {}) {
  const rig = await flatRig()
  const { body, wheels, vehicle: driven } = placeVehicle(rig, kind, options)
  rig.run(90)
  return {
    ...rig,
    body,
    wheels,
    /** Where each wheel was placed on the body. */
    placed: MACHINES[kind].wheels,
    vehicle: driven,
    /** Drives with `input` for `seconds`. */
    hold(input: Partial<VehicleInput>, seconds: number) {
      driven.drive({ ...RELEASED, ...input })
      rig.run(Math.round(seconds * 60))
    },
    /** The body's roll about its forward axis, radians: its right side's rise (`rollOf`). */
    roll: () => rollOf(rig, body),
    /** Steers with `input` for `seconds`: the turn's lateral acceleration `v × yaw rate` over g,
     *  as a lean `atan(a / g)`, radians. */
    turning(input: Partial<VehicleInput>, seconds: number) {
      const yaw = rig.yaw(body)
      driven.drive({ ...RELEASED, ...input })
      rig.run(Math.round(seconds * 60))
      const turned = Math.abs(turnOf(yaw, rig.yaw(body)))
      return Math.atan((driven.speed * turned) / seconds / 9.81)
    },
    /** How far the body's up leans from the world's, radians. */
    tilt() {
      const [x, , z] = rig.turn(body)
      return 2 * Math.asin(Math.min(1, Math.hypot(x, z)))
    },
  }
}

/** A vehicle rig (`vehicleRig`). */
export type VehicleRig = Awaited<ReturnType<typeof vehicleRig>>

/** The commands the rig's vehicles send for the specs set since the last tick, read and kept for
 *  the next step. */
export function sent(rig: Pick<VehicleRig, 'vehicles' | 'writer'>) {
  rig.vehicles.flush()
  const words = rig.writer.take()
  rig.writer.put(words)
  return words
}

/** A car of `options` from standstill: `watch` read after every step of `seconds` of `input`. */
export async function driveCar(
  options: Partial<VehicleOptions>,
  input: Partial<VehicleInput>,
  seconds: number,
  watch: (rig: VehicleRig) => void = () => {},
) {
  const rig = await vehicleRig('car', options)
  for (let s = 0; s < seconds * 60; s++) {
    rig.hold(input, 1 / 60)
    watch(rig)
  }
  return rig
}

/** The steps a car of `options` takes to reach 10 m/s at full throttle, free of its tyres' grip
 *  (`UNLIMITED`): the traction limit would hold every engine at that grip, whatever its torque. */
export async function until10(options: Partial<VehicleOptions>) {
  let steps = 0
  await driveCar({ ...UNLIMITED, ...options }, { throttle: 1 }, 5, (rig) => {
    steps += +(rig.vehicle.speed < 10)
  })
  return steps
}

/** Kilometres an hour, in metres a second. */
export const kmh = (speed: number) => speed / 3.6

/** Full throttle until the car runs at `speed` m/s, within `seconds`. */
export function reach(rig: VehicleRig, speed: number, seconds: number) {
  for (let s = 0; s < seconds * 60 && rig.vehicle.speed < speed; s++)
    rig.hold({ throttle: 1 }, PHYSICS_STEP)
  assert.ok(rig.vehicle.speed >= speed, `reaches ${speed} m/s: ${rig.vehicle.speed} m/s`)
}

/** The car's engine against its driven rear wheels' mean spin at the clutch through its gear —
 *  its reverse below 0 —, rpm: what the clutch slips. */
export function clutchSlip({ vehicle }: { vehicle: Vehicle }) {
  const CAR = VEHICLE_SPECS.car
  const [, , rearLeft, rearRight] = vehicle.wheelStates
  const spin = (Math.abs(rearLeft.angularVelocity) + Math.abs(rearRight.angularVelocity)) / 2
  const ratio = vehicle.gear < 0 ? CAR.reverse : CAR.gears[vehicle.gear - 1]
  return vehicle.rpm - (spin * ratio * CAR.finalDrive * 60) / TAU
}
