import {
  BODY_INDEX,
  GENERATION_SHIFT,
  GENERATIONS,
} from '../../../../sdk-core/src/physics/layout.ts'
import {
  VEHICLE_STATE_WORDS,
  WHEEL_POSE_WORDS,
  WHEEL_STATE_WORDS,
} from '../../../../sdk-core/src/physics/vehicle/vehicleLayout.ts'
import {
  writeDrive,
  writeUnvehicle,
  writeVehicle,
  writeVehicleTune,
} from '../../../../sdk-core/src/physics/vehicle/vehicleCommands.ts'
import type { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import type { Vehicle } from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import { slerpArc } from '../../../../math/src/quaternion/quaternion.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import type { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { createPhysicsBodies } from '../bodies/bodies.ts'
import { createSimulatedIds, engineIdOf } from '../simulatedIds.ts'
import { interpolateAll, landAll } from '../drawnPoses.ts'
import type { TickRecords } from '../protocol.ts'
import { createTwoSteps, drawEach, eachRecord } from '../step/twoSteps.ts'
import {
  dropVehicleMarks,
  layVehicleMarks,
  vehicleMarksMade,
} from '../../../../sdk-core/src/modules/marks/laying/engine.ts'

/** Each wheel's pose as the page placed it, given back when the vehicle leaves the simulation. */
type Rest = { position: Vector3; quaternion: Quaternion }[]

/** A made vehicle: its body's engine id, its wheels at rest, and its wheels' two states
 *  (`../step/twoSteps.ts`, `WHEEL_POSE_WORDS` a wheel) with the arc between their turns
 *  (`slerpArc`, 3 a wheel). */
type Made = {
  vehicle: Vehicle
  body: number
  rest: Rest
  from: Float32Array
  to: Float32Array
  arcs: Float64Array
}

/** A wheel's turn as the worker sent it: composed with its rest in one write, an unchanged one
 *  notifies nobody. */
const turned = new Quaternion()
/** The wheels drawn, every one listed (`interpolateAll`), grown to the most a vehicle has. */
let wheels = new Int32Array(0),
  position = new Float64Array(0),
  quaternion = new Float64Array(0)

/** Draws the wheels of `made` at `t` of its step. */
function drawWheels({ vehicle, rest, from, to, arcs }: Made, t: number) {
  const count = rest.length,
    s = vehicle.body.scale
  if (wheels.length < count) {
    wheels = Int32Array.from({ length: count }, (_, i) => i)
    ;[position, quaternion] = [new Float64Array(count * 3), new Float64Array(count * 4)]
  }
  if (t === 1) landAll(wheels, count, to, position, quaternion)
  else interpolateAll(wheels, count, from, to, arcs, t, position, quaternion)
  for (let i = 0; i < count; i++) {
    const p = i * 3,
      q = i * 4,
      wheel = vehicle.wheels[i]
    // A wheel the page destroyed is drawn no more; the module's wheel rolls on under the body.
    if (!wheel._alive) continue
    wheel.position.set(position[p] / s.x, position[p + 1] / s.y, position[p + 2] / s.z)
    turned.set(quaternion[q], quaternion[q + 1], quaternion[q + 2], quaternion[q + 3])
    wheel.quaternion.multiplyQuaternions(turned, rest[i].quaternion)
  }
}

/** The vehicles on their way, by their id's slot (fewer than the bodies, each needing one), and
 *  the vehicle drawn under each. */
function createVehicleDrawing(capacity: number) {
  const steps2 = createTwoSteps(capacity)
  const byKey: (Made | undefined)[] = []
  /** Draws the wheels of the vehicle under `key` at `t` of its step. */
  const draw = (key: number, t: number) => drawWheels(byKey[key]!, t)
  return {
    steps2,
    byKey,
    draw,
    drawAll: drawEach(draw),
    alive: (key: number) => byKey[key] !== undefined,
  }
}

/** The made vehicle on `body`: its wheels at rest as the page placed them, and their states. */
function madeOf(vehicle: Vehicle, body: number): Made {
  const rest = vehicle.wheels.map((w) => ({
    position: w.position.clone(),
    quaternion: w.quaternion.clone(),
  }))
  const count = rest.length
  const [from, to] = [
    new Float32Array(count * WHEEL_POSE_WORDS),
    new Float32Array(count * WHEEL_POSE_WORDS),
  ]
  return { vehicle, body, rest, from, to, arcs: new Float64Array(count * 3) }
}

/** What is done with one vehicle record of `words` (`floats` the same words): its vehicle, its
 *  tyres' first word (`WHEEL_TYRE_AT`), after its wheels' poses, and the record's. */
type RecordVisit = (
  vehicle: Vehicle,
  words: Uint32Array,
  floats: Float32Array,
  tyres: number,
  at: number,
) => void

/** The vehicle a record under `id` is of: the one its slot holds (`VehicleLive.tenants`) where
 *  `id`'s generation is one of its tenure's — its id now, or one it held before it was made again,
 *  whose records, the steps it took before, are still on their way —, else `null`: a vehicle gone,
 *  or one that held the slot before it. */
function vehicleUnder(live: Pick<VehicleLive, 'ids' | 'tenants' | 'since'>, id: number) {
  const slot = id & BODY_INDEX,
    vehicle = live.tenants[slot]
  if (!vehicle) return null
  const since = live.since[slot],
    age = ((id >>> GENERATION_SHIFT) - since + GENERATIONS) % GENERATIONS,
    span = (live.ids.generation[slot] - since + GENERATIONS) % GENERATIONS
  return age <= span ? vehicle : null
}

/** Hands `visit` each of the `length` words of vehicle records `words` whose vehicle is still made
 *  (`vehicleUnder`), under its id or under one it held before it was made again, one gone
 *  skipped. */
function eachMadeRecord(
  live: Pick<VehicleLive, 'ids' | 'tenants' | 'since'>,
  words: Uint32Array,
  floats: Float32Array,
  length: number,
  visit: RecordVisit,
) {
  for (let at = 0; at < length;) {
    const vehicle = vehicleUnder(live, words[at]),
      items = at + VEHICLE_STATE_WORDS
    if (vehicle) visit(vehicle, words, floats, items + words[at + 1] * WHEEL_POSE_WORDS, at)
    at = items + words[at + 1] * WHEEL_STATE_WORDS
  }
}

/** A record read into what the page reads of its vehicle (`speed`, `rpm`, `gear`, its tyres
 *  following its wheels' poses, read when the page reads them). */
const noteState: RecordVisit = (vehicle, words, floats, tyres, at) => {
  vehicle._state(floats[at + 2], floats[at + 3], floats[at + 4])
  vehicle._noteTyres(words, tyres)
}

/** What a session's vehicles are read and drawn by (`createPhysicsVehicles`). */
type VehicleLive = {
  ids: ReturnType<typeof createSimulatedIds<Vehicle>>
  made: Map<Vehicle, Made>
  /** By an id's slot, the vehicle that holds it through each of its makings, from the one that took
   *  it until it is taken out for good: made again, a vehicle takes the slot it left
   *  (`createSimulatedIds` takes the last freed first). `null` once none holds it. */
  tenants: (Vehicle | null)[]
  /** By an id's slot, the generation its tenant first took it at. */
  since: number[]
  steps2: ReturnType<typeof createTwoSteps>
  byKey: (Made | undefined)[]
  draw: (key: number, t: number) => void
}

/** A tick's vehicle states, after `steps` fixed steps: each wheel's two states kept, to draw. */
function receiveStates(live: VehicleLive, records: TickRecords | null, steps: number) {
  const { ids, made, steps2, byKey, draw } = live
  steps2.begin(steps)
  if (records)
    eachRecord(records, VEHICLE_STATE_WORDS, WHEEL_STATE_WORDS, (id, newest, before) => {
      const vehicle = ids.of(id),
        own = vehicle && made.get(vehicle)
      if (!own) return
      const key = id & BODY_INDEX
      if (!steps2.record(key, own, newest, before, byKey[key] !== own)) return
      byKey[key] = own
      for (let i = 0; i < own.rest.length; i++) {
        const turn = i * WHEEL_POSE_WORDS + 3
        slerpArc(own.arcs, i * 3, own.from, turn, own.to, turn)
      }
    })
  steps2.end((key) => byKey[key] && draw(key, 1))
}

/** Takes `vehicle` out of the simulation: its id let go of, each wheel back at the pose the page
 *  placed it at — one it destroyed since has none —, the vehicle still, every wheel off the
 *  ground. */
function dropVehicle(live: VehicleLive, writer: CommandWriter, vehicle: Vehicle) {
  writeUnvehicle(writer, vehicle._id)
  live.ids.release(vehicle._id)
  live.byKey[vehicle._id & BODY_INDEX] = undefined
  live.made.get(vehicle)!.rest.forEach(({ position, quaternion }, i) => {
    const wheel = vehicle.wheels[i]
    if (!wheel._alive) return
    wheel.position.copy(position)
    wheel.quaternion.copy(quaternion)
  })
  live.made.delete(vehicle)
  vehicle._rest()
  vehicle._host = null
  vehicle._id = -1
}

/** Makes `vehicle` on its body's engine id under a fresh id, heard by `host`, once its body is
 *  simulated; a wheel the page destroyed has no place to be read from: then it is not made. */
function connectVehicle(
  live: VehicleLive,
  writer: CommandWriter,
  bodies: ReturnType<typeof createPhysicsBodies>,
  host: NonNullable<Vehicle['_host']>,
  vehicle: Vehicle,
) {
  const body = engineIdOf(bodies, vehicle.body)
  if (body < 0 || vehicle._host || vehicle.wheels.some((wheel) => !wheel._alive)) return
  const id = live.ids.take(vehicle),
    slot = id & BODY_INDEX
  // Made again, it holds the slot it left: its tenure runs on, the records it left on their way
  // read as its own. Another slot's, or its first making: a tenure begins.
  if (live.tenants[slot] !== vehicle) {
    live.tenants[slot] = vehicle
    live.since[slot] = id >>> GENERATION_SHIFT
  }
  writeVehicle(writer, id, body, vehicle)
  writeDrive(writer, id, vehicle)
  live.made.set(vehicle, madeOf(vehicle, body))
  // Its wheels at the pose the physics read their sizes in: the widths its marks are laid by.
  vehicleMarksMade(vehicle)
  vehicle._host = host
  vehicle._id = id
}

/**
 * The vehicles of a session: which are made in the simulation, under which id (a slot and its
 * generation). A vehicle is made once its body is simulated, and taken out when the body leaves
 * or is rebuilt, or the vehicle is removed; a spec set (`vehicle.set`) is sent once a tick, in
 * place (VEHICLE_TUNE), or by making the vehicle again where it asks. Its speed, engine, gear and
 * wheels' tyres (`vehicle.wheelStates`) are read from each tick's state, and its tyre marks laid
 * from each step's, as it comes or held for the per-step hooks' delay (`note`, `lay`,
 * `../step/stepReads.ts`); its wheels are drawn at
 * the bodies' time between their two states (`../step/twoSteps.ts`), a wheel's place on their
 * line and its turn on their arc, as a body is (`interpolateAll`); past the newest, while the next
 * tick is late, on along that line and arc: their last step continued, the law of everything the
 * simulation gives no velocity (soft vertices and feet too, `lerpArray`).
 */
export function createPhysicsVehicles(
  writer: CommandWriter,
  bodies: ReturnType<typeof createPhysicsBodies>,
  invalidate: () => void,
) {
  const made = new Map<Vehicle, Made>()
  const ids = createSimulatedIds<Vehicle>()
  const { steps2, byKey, draw, drawAll, alive } = createVehicleDrawing(bodies.generation.length)
  const live: VehicleLive = { ids, made, tenants: [], since: [], steps2, byKey, draw }
  /** The vehicles whose spec was set since the last tick, each whether it is made again. */
  const tuned = new Map<Vehicle, boolean>()
  const host: NonNullable<Vehicle['_host']> = {
    drive(vehicle) {
      writeDrive(writer, vehicle._id, vehicle)
      invalidate()
    },
    tune(vehicle, rebuild) {
      tuned.set(vehicle, rebuild || (tuned.get(vehicle) ?? false))
      invalidate()
    },
    meshOf: bodies.meshOf,
    moves: bodies.moves,
  }
  const drop = (vehicle: Vehicle) => dropVehicle(live, writer, vehicle)
  /** `vehicle` taken out for good, not made again: its slot's tenure ended, so its records still on
   *  their way are read no more, and its tyre marks' tracks let go with it. */
  const remove = (vehicle: Vehicle) => {
    live.tenants[vehicle._id & BODY_INDEX] = null
    drop(vehicle)
    dropVehicleMarks(vehicle)
  }
  const connect = (vehicle: Vehicle) => connectVehicle(live, writer, bodies, host, vehicle)
  /** `vehicle` made again (its body rebuilt, or a size of its wheels set): its tracks run on
   *  through it, laid from the records of the steps it took before as they come (`vehicleUnder`),
   *  so a strip goes on along its curve; one that cannot be (a wheel destroyed, its body out) is out
   *  for good, its tenure ended and its tracks let go with it. */
  const remake = (vehicle: Vehicle) => {
    const slot = vehicle._id & BODY_INDEX
    drop(vehicle)
    connect(vehicle)
    if (made.has(vehicle)) return
    live.tenants[slot] = null
    dropVehicleMarks(vehicle)
  }
  return {
    /** Brings the made vehicles in line with `vehicles` and with the bodies, after the bodies: one
     *  gone removed, one whose body was rebuilt made again (`remake`), once — made again, it
     *  comes back at the map's end on its new body. */
    reconcile(vehicles: ReadonlySet<Vehicle>) {
      for (const [vehicle, { body }] of made)
        if (!vehicles.has(vehicle)) remove(vehicle)
        else if (engineIdOf(bodies, vehicle.body) !== body) remake(vehicle)
      for (const vehicle of vehicles) if (!made.has(vehicle)) connect(vehicle)
    },
    /** Sends each spec set since the last tick: in place, or by making the vehicle again. */
    flush() {
      for (const [vehicle, rebuild] of tuned) {
        const own = made.get(vehicle)
        if (!own) continue
        if (!rebuild) writeVehicleTune(writer, vehicle._id, own.body, vehicle)
        else remake(vehicle)
      }
      tuned.clear()
    },
    receive: (records: TickRecords | null, steps: number) => receiveStates(live, records, steps),
    /** The `length` words of vehicle records `words` (`floats` the same words) read into what the
     *  page reads of each (`noteState`): as a tick comes, or held for the per-step hooks' delay
     *  (`../step/stepReads.ts`). Nothing is allocated. */
    note: (words: Uint32Array, floats: Float32Array, length: number) =>
      eachMadeRecord(live, words, floats, length, noteState),
    /** The tyre marks the wheels leave, laid from the records each step of a tick wrote, in their
     *  order (`TickRecords.steps`), so a slide of one step marks whatever the steps a tick takes
     *  (`layVehicleMarks`). Nothing is allocated but a vehicle's first marks. */
    lay: (words: Uint32Array, floats: Float32Array, length: number) =>
      eachMadeRecord(live, words, floats, length, layVehicleMarks),
    /** Draws every moving vehicle's wheels at `t` of their step (`along`), `waiting` while the
     *  page waits for the worker's next state; whether any is still on its way. */
    apply: (t: number, waiting: boolean) => steps2.apply(t, waiting, alive, drawAll),
    clear() {
      for (const vehicle of [...made.keys()]) remove(vehicle)
      tuned.clear()
    },
  }
}
