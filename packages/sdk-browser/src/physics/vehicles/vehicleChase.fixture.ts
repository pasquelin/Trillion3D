// The chase the vehicles' determinism is proven on (`vehicleDeterminism.test.ts`): eighteen
// vehicles — a player's car, police cars, traffic, a motorcycle and a tracked hull —, three of the
// module's batches of step listeners, aimed at each other and at crates on stone, driven by a
// script of each step's pedals, wheel and gear, rain on the police and a few settings set live:
// the module given the words a page writes.
import { createHash, type Hash } from 'node:crypto'
import { HALF_PI } from '../../../../math/src/constants.ts'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import {
  BODY_INDEX,
  EVENT,
  EVENT_WORDS,
  FLAG,
  MOTION,
  POSE_WORDS,
} from '../../../../sdk-core/src/physics/layout.ts'
import {
  vehicle,
  type Vehicle,
  type VehicleInput,
  type VehicleKind,
  type VehicleOptions,
} from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import {
  writeDrive,
  writeVehicle,
  writeVehicleTune,
} from '../../../../sdk-core/src/physics/vehicle/vehicleCommands.ts'
import {
  VEHICLE_STATE_WORDS,
  WHEEL_STATE_WORDS,
} from '../../../../sdk-core/src/physics/vehicle/vehicleLayout.ts'
import type { VehicleSpec } from '../../../../sdk-core/src/physics/vehicle/vehicleSpec.ts'
import type { JoltModule } from '../joltModule.ts'
import { body, id } from '../records.fixture.ts'
import { sortedEvents } from '../stateDump.fixture.ts'
import { machineOf, RELEASED } from './vehicles.fixture.ts'

/** A driver's input at second `t` of the chase, over the pedals and wheel released. */
type Driver = (t: number) => Partial<VehicleInput>
/** A vehicle of the chase: its kind, where it starts on the ground (`x, z`), the way it heads
 *  (radians about y; 0 is −z), its driver and its spec over its kind's. */
interface Role {
  kind: VehicleKind
  at: readonly [number, number]
  heading: number
  driver: Driver
  options?: Partial<VehicleOptions>
}

const [EAST, WEST] = [-HALF_PI, HALF_PI]
/** The heading from `from` to `to`, on the ground. */
const toward = ([x, z]: readonly number[], [tx, tz]: readonly number[]) =>
  Math.atan2(x - tx, z - tz)

/** The player: a manual gearbox, up through three gears, a handbrake turn, then reverse; the
 *  clutch open for a tenth of a second at each shift. */
function player(t: number): Partial<VehicleInput> {
  const gear = t < 1.5 ? 1 : t < 3 ? 2 : t < 5 ? 3 : t < 7 ? 2 : -1
  const shifting = [1.5, 3, 5, 7].some((at) => t >= at && t < at + 0.1)
  const braking = t >= 5 && t < 7,
    turning = t >= 5.5 && t < 6
  return {
    throttle: braking ? 0.2 : 1,
    brake: braking ? 0.8 : 0,
    steer: turning ? 1 : 0,
    handbrake: turning,
    gear,
    clutch: shifting ? 0 : 1,
  }
}
/** A police car: flat out, turned by `turn` from the second to the third second, stopped from
 *  the eighth. */
const police =
  (turn: number): Driver =>
  (t) => ({ throttle: t < 8 ? 1 : 0, brake: t < 8 ? 0 : 1, steer: t >= 2 && t < 3 ? turn : 0 })
/** A traffic car at `throttle`, braking from the eighth second. */
const traffic =
  (throttle: number): Driver =>
  (t) => ({ throttle: t < 8 ? throttle : 0, brake: t < 8 ? 0 : 1 })
const parked: Driver = () => ({})
const weaving: Driver = (t) => ({ throttle: 0.8, steer: 0.3 * Math.sin(2 * t) })
/** The hull: on to the crates' stack, stopped, then turned on the spot. */
const hull: Driver = (t) => ({
  throttle: t < 7 ? 1 : 0,
  brake: t >= 7 && t < 8 ? 1 : 0,
  steer: t >= 8 ? 1 : 0,
})

/** A car of the chase. */
const car = (
  at: readonly [number, number],
  heading: number,
  driver: Driver,
  options: Partial<VehicleOptions> = {},
): Role => ({ kind: 'car', at, heading, driver, options })
const POLICE: Partial<VehicleOptions> = { maxTorque: 650, antiRoll: 1.5 }
/** Where the first two police cars make for: the player's road, 20 m ahead of it. */
const MEETING = [0, -20] as const
/** The chase: the police converging two by two on the player's road, two head-on pairs each with
 *  a parked car on their line, a row on the crates' line the later ones faster, a car parked on
 *  the player's road, a motorcycle weaving behind it, a hull aimed at the crates' stack. */
const ROLES: readonly Role[] = [
  car([0, 0], 0, player, { gearbox: 'manual' }),
  car([-12, 10], toward([-12, 10], MEETING), police(0), POLICE),
  car([12, 10], toward([12, 10], MEETING), police(0), POLICE),
  car([-6, 16], 0, police(0.4), POLICE),
  car([6, 16], 0, police(-0.4), POLICE),
  car([-35, -60], EAST, traffic(0.8)),
  car([35, -60], WEST, traffic(0.8)),
  car([8, -60], EAST, parked),
  car([-35, 40], EAST, traffic(0.7)),
  car([35, 40], WEST, traffic(0.9)),
  car([-8, 40], WEST, parked),
  ...[0, 1, 2, 3].map((j) => car([-50 - 10 * j, 25], EAST, traffic(0.5 + 0.15 * j))),
  car([0, -25], 0, parked),
  { kind: 'motorcycle', at: [-3, 4], heading: 0, driver: weaving },
  { kind: 'tracked', at: [20, -20], heading: toward([20, -20], [0, -40]), driver: hull },
]
/** The police's places in `ROLES`, the step rain falls on them (grip 0.6), and the settings set
 *  live at their step on the vehicle at their place. */
const POLICE_AT = [1, 2, 3, 4]
const RAIN = 240
const TUNES: readonly [number, number, Partial<VehicleSpec>][] = [
  [150, 0, { antiRoll: 1.5, camber: -0.02 }],
  [300, 17, { trackGrip: 1.4 }],
  [360, 16, { leanSmoothing: 0.5 }],
  [420, 5, { wheelCast: 'sphere' }],
]
/** The crates: a stack of two columns three high on the player's road, a row on the traffic's. */
const CRATES = [
  ...[0, 1, 2].flatMap((k) => [-0.55, 0.55].map((x) => [x, 0.5 + k, -40])),
  ...[-20, -12, -4, 4, 12, 20].map((x) => [x, 0.5, 25]),
]
/** Slots: the ground, the crates, then the vehicles' bodies. */
const FIRST_BODY = 1 + CRATES.length
/** The vehicles of the chase: more than two of the module's batches of step listeners, of 8. */
export const CHASE_VEHICLES = ROLES.length

/** The made vehicles of the chase: each its role, its vehicle and its body's engine id. */
type Cast = { role: Role; vehicle: Vehicle; body: number }[]

/** Writes the ground, the crates and the vehicles' bodies and vehicles; the vehicle at place `k`
 *  is made under id `id(k)`. */
function setUp(writer: CommandWriter): Cast {
  writer.gravity([0, -9.81, 0])
  writer.add({ ...body(id(0), MOTION.static, -0.5, 1), size: [400, 0.5, 400], friction: 1 })
  CRATES.forEach((position, c) =>
    writer.add({ ...body(id(1 + c), MOTION.dynamic, 0, 0.5, FLAG.events), density: 150, position }),
  )
  return ROLES.map((role, k) => {
    const { body: mesh, wheels, machine, height } = machineOf(role.kind)
    const engine = id(FIRST_BODY + k)
    writer.add({
      ...body(engine, MOTION.dynamic, height, 0, FLAG.events),
      position: [role.at[0], height, role.at[1]],
      quaternion: [0, Math.sin(role.heading / 2), 0, Math.cos(role.heading / 2)],
      size: [machine.size[0] / 2, machine.size[1] / 2, machine.size[2] / 2],
      mass: machine.mass,
    })
    const made = vehicle[role.kind](mesh, { wheels, ...role.options })
    writeVehicle(writer, id(k), engine, made)
    return { role, vehicle: made, body: engine }
  })
}

/** Writes step `step`'s input of every vehicle, and the tunes of that step. */
function script(writer: CommandWriter, cast: Cast, step: number) {
  cast.forEach(({ role, vehicle: made }, k) => {
    made.drive({ ...RELEASED, ...role.driver(step / 60) })
    writeDrive(writer, id(k), made)
  })
  const tune = (k: number) => writeVehicleTune(writer, id(k), cast[k].body, cast[k].vehicle)
  if (step === RAIN)
    for (const k of POLICE_AT) {
      cast[k].vehicle.grip = 0.6
      tune(k)
    }
  for (const [at, k, spec] of TUNES)
    if (at === step) {
      cast[k].vehicle.set(spec)
      tune(k)
    }
}

/** Hashes a step's poses in the order of their bodies' slots — the module lists them in the order
 *  its threads woke them —, each body's last kept in `last`, by slot. */
function hashPoses(hash: Hash, words: Uint32Array, last: Map<number, number[]>) {
  const records = Array.from({ length: words.length / POSE_WORDS }, (_, r) =>
    words.subarray(r * POSE_WORDS, (r + 1) * POSE_WORDS),
  ).sort((a, b) => (a[0] & BODY_INDEX) - (b[0] & BODY_INDEX))
  for (const record of records) {
    hash.update(record)
    last.set(record[0] & BODY_INDEX, Array.from(record))
  }
}

/** Hashes a step's vehicle states, in the order of their ids, each vehicle's last kept in `last`,
 *  by id. */
function hashVehicles(hash: Hash, words: Uint32Array, last: Map<number, number[]>) {
  hash.update(words)
  for (let at = 0; at < words.length;) {
    const end = at + VEHICLE_STATE_WORDS + words[at + 1] * WHEEL_STATE_WORDS
    last.set(words[at], Array.from(words.subarray(at, end)))
    at = end
  }
}

/** Counts the pairs a step's events tell began touching: two vehicles, a vehicle and a crate. */
function countHits(events: Uint32Array, hits: { vehicles: number; crates: number }) {
  for (let at = 0; at < events.length; at += EVENT_WORDS) {
    if (events[at] !== EVENT.begin) continue
    const [a, b] = [events[at + 1] & BODY_INDEX, events[at + 2] & BODY_INDEX]
    // The ground is slot 0, the crates the slots below the vehicles' bodies.
    const vehicles = Number(a >= FIRST_BODY) + Number(b >= FIRST_BODY)
    if (vehicles === 2) hits.vehicles++
    else if (vehicles === 1 && a > 0 && b > 0) hits.crates++
  }
}

/** What the chase reads of a module. */
type Stepped = Pick<JoltModule, 'step' | 'poses' | 'events' | 'vehicles'>

/**
 * The chase run on the physics module for `steps` steps of 1/60 s: the SHA-256 of each step's
 * words — its poses by slot, its events as a set (`sortedEvents`) and its vehicles' states with
 * their wheels' —, each body's last pose by slot, each vehicle's last state by id, and the
 * collisions told.
 */
export function chase(physics: Stepped, steps = 600) {
  const writer = new CommandWriter()
  const cast = setUp(writer)
  physics.step(writer.take(), 0)
  const hashes: string[] = []
  const poses = new Map<number, number[]>(),
    states = new Map<number, number[]>(),
    hits = { vehicles: 0, crates: 0 }
  for (let s = 0; s < steps; s++) {
    script(writer, cast, s)
    const posed = physics.step(writer.take(), 1 / 60)
    const hash = createHash('sha256')
    hashPoses(hash, physics.poses(posed), poses)
    const events = sortedEvents(physics.events())
    hash.update(events)
    countHits(events, hits)
    hashVehicles(hash, physics.vehicles(), states)
    hashes.push(hash.digest('hex'))
  }
  return { hashes, poses, states, hits }
}

/** A chase run (`chase`). */
export type Chase = ReturnType<typeof chase>

/** The first step at which two chases' words differ, -1 where none does. */
export const firstDivergence = (a: Chase, b: Chase) =>
  a.hashes.findIndex((hash, s) => hash !== b.hashes[s])
