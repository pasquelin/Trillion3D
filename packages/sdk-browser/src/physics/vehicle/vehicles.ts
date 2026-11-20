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
import { readTyres, rebuilds } from '../../../../sdk-core/src/physics/vehicle/vehicleHosted.ts'
import { slerpArc } from '../../../../math/src/quaternion/quaternion.ts'
import type { createPhysicsBodies } from '../bodies/bodies.ts'
import { createSimulatedIds, engineIdOf } from '../simulatedIds.ts'
import type { TickRecords } from '../protocol.ts'
import { eachRecord, type createTwoSteps } from '../step/twoSteps.ts'
import { createVehicleDrawing, madeOf, type Made } from './vehicleDrawing.ts'
import {
  dropVehicleMarks,
  layVehicleMarks,
  vehicleMarksMade,
} from '../../../../sdk-core/src/modules/marks/laying/engine.ts'
import {
  dropVehicleVoices,
  voiceVehicle,
} from '../../../../sdk-core/src/modules/vehicleSounds/voicing/engine.ts'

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

/** A record read into what the page reads of its vehicle (`speed`, `rpm`, `gear`, `throttle`,
 *  `mass`, its tyres following its wheels' poses, read when the page reads them), and into the
 *  sounds it makes (`voiceVehicle`, its limiter's word among them). */
const noteState: RecordVisit = (vehicle, words, floats, tyres, at) => {
  const f = floats
  vehicle._state(f[at + 2], f[at + 3], f[at + 4], f[at + 5], f[at + 6], f[at + 7])
  vehicle._noteTyres(words, tyres)
  voiceVehicle(vehicle, words, floats, tyres)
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

/** The host a made vehicle is heard by (`Vehicle._host`): its drive sent at once, a spec set kept
 *  in `tuned` for the next tick (`flush`), made again if one set asks (`rebuilds`) — each asking
 *  for a frame (`invalidate`) —, the bodies' meshes and motion, by engine id, its tyre marks
 *  read, and its tyres' words read into its wheels' states (`readTyres`). */
function vehicleHost(
  writer: CommandWriter,
  bodies: ReturnType<typeof createPhysicsBodies>,
  invalidate: () => void,
  tuned: Map<Vehicle, boolean>,
): NonNullable<Vehicle['_host']> {
  return {
    drive(vehicle) {
      writeDrive(writer, vehicle._id, vehicle)
      invalidate()
    },
    tune(vehicle, before) {
      const rebuild = rebuilds(before, vehicle.spec, vehicle.wheels.length)
      tuned.set(vehicle, rebuild || (tuned.get(vehicle) ?? false))
      invalidate()
    },
    meshOf: bodies.meshOf,
    moves: bodies.moves,
    readTyres: (tyres, words, floats) => readTyres(tyres, words, floats, bodies.meshOf),
  }
}

/** How a session's vehicle comes into the simulation (`connect`), is made again (`remake`) and is
 *  taken out for good (`remove`), on `live`, heard by `host`. */
function createVehicleMaking(
  live: VehicleLive,
  writer: CommandWriter,
  bodies: ReturnType<typeof createPhysicsBodies>,
  host: NonNullable<Vehicle['_host']>,
) {
  const drop = (vehicle: Vehicle) => dropVehicle(live, writer, vehicle)
  const connect = (vehicle: Vehicle) => connectVehicle(live, writer, bodies, host, vehicle)
  return {
    connect,
    /** `vehicle` taken out for good, not made again: its slot's tenure ended, so its records still
     *  on their way are read no more, and its tyre marks' tracks and its sounds let go with it. */
    remove(vehicle: Vehicle) {
      live.tenants[vehicle._id & BODY_INDEX] = null
      drop(vehicle)
      dropVehicleMarks(vehicle)
      dropVehicleVoices(vehicle)
    },
    /** `vehicle` made again (its body rebuilt, or a size of its wheels set): its tracks run on
     *  through it, laid from the records of the steps it took before as they come (`vehicleUnder`),
     *  so a strip goes on along its curve; one that cannot be (a wheel destroyed, its body out) is
     *  out for good, its tenure ended and its tracks let go with it. */
    remake(vehicle: Vehicle) {
      const slot = vehicle._id & BODY_INDEX
      drop(vehicle)
      connect(vehicle)
      if (live.made.has(vehicle)) return
      live.tenants[slot] = null
      dropVehicleMarks(vehicle)
      dropVehicleVoices(vehicle)
    },
  }
}

/**
 * The vehicles of a session: which are made in the simulation, under which id (a slot and its
 * generation). A vehicle is made once its body is simulated, and taken out when the body leaves
 * or is rebuilt, or the vehicle is removed; a spec set (`vehicle.set`) is sent once a tick, in
 * place (VEHICLE_TUNE), or by making the vehicle again where it asks. Its speed, engine, gear and
 * wheels' tyres (`vehicle.wheelStates`) are read from each tick's state, its sounds voiced from
 * it (`voiceVehicle`), and its tyre marks laid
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
  const host = vehicleHost(writer, bodies, invalidate, tuned)
  const { connect, remove, remake } = createVehicleMaking(live, writer, bodies, host)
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
     *  page reads of each and the sounds it makes (`noteState`): as a tick comes, or held for the
     *  per-step hooks' delay (`../step/stepReads.ts`). Nothing is allocated but a vehicle's first
     *  sounds. */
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
