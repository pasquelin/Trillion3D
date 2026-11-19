import type { CommandWriter } from '../commands.ts'
import { OP } from '../layout.ts'
import type { Vehicle } from './vehicle.ts'
import type { VehicleSpec } from './vehicleSpec.ts'
import {
  GEARBOX,
  NOT_GIVEN,
  VEHICLE,
  VEHICLE_AT,
  VEHICLE_HEAD_WORDS,
  VEHICLE_WORDS,
  WHEEL_CAST,
} from './vehicleLayout.ts'
import { wheelsOf } from './vehicleWheels.ts'

/** A limit of none (`null`: a limited slip, the traction limit, the anti-lock) as the module reads
 *  it: no bound, `Infinity` (an open differential, a throttle or brakes left whole). */
const unbounded = (limit: number | null) => limit ?? Infinity

/** The floats of VEHICLE at `VEHICLE_AT`, past its header, `null` written as `NOT_GIVEN`, a limit
 *  of none as `Infinity` (`unbounded`). */
function machineWords(s: VehicleSpec) {
  const words = new Array<number>(VEHICLE_WORDS - VEHICLE_HEAD_WORDS).fill(0)
  const put = (name: keyof typeof VEHICLE_AT, ...values: (number | boolean | null)[]) => {
    const at = VEHICLE_AT[name] - VEHICLE_HEAD_WORDS
    values.forEach((value, k) => (words[at + k] = Number(value ?? NOT_GIVEN)))
  }
  // An engine of no torque is no drive, whichever of its two it was given by (`maxTorque`).
  put('torquePerKg', s.maxTorque === 0 ? 0 : s.torquePerKg, s.maxTorque ?? 0)
  put('idleRpm', s.idleRPM, s.maxRPM, s.engineInertia, s.engineDamping, GEARBOX[s.gearbox])
  put('shiftUpRpm', s.shiftUpRPM, s.shiftDownRPM, s.clutch)
  put('switchTime', s.switchTime, s.clutchReleaseTime, s.switchLatency, s.finalDrive)
  const [limitedSlip, centreLimitedSlip] = [
    unbounded(s.limitedSlip),
    unbounded(s.centreLimitedSlip),
  ]
  put('steerTime', s.steerTime, s.brakeGrip, s.antiRoll, limitedSlip, centreLimitedSlip)
  put('maxPitchRollAngle', s.maxPitchRollAngle, s.enabled, s.solverPriority)
  put('velocitySteps', s.velocitySteps, s.positionSteps, s.wheelTestInterval)
  put('wheelCast', WHEEL_CAST[s.wheelCast], s.wheelCastRounding, s.maxWheelSlope)
  put('gravity', s.gravity !== null, ...(s.gravity ?? [0, 0, 0]))
  put('trackTurn', s.trackTurn, s.trackInertia, s.trackDamping, s.trackBrakeTorque)
  put('sprockets', ...(s.sprockets ?? [NOT_GIVEN, NOT_GIVEN]))
  put('maxLean', s.maxLean, s.leanFrequency, s.leanDamping, s.leanStiffness, s.leanDampingRate)
  put('leanIntegral', s.leanIntegral, s.leanIntegralDecay, s.leanSmoothing)
  put('leanControl', s.leanControl, s.leanSteerLimit)
  put('rollingResistance', s.rollingResistance, s.airDrag, s.engineBraking, s.coastBrake)
  const [tractionLimit, antiLock] = [unbounded(s.tractionLimit), unbounded(s.antiLock)]
  put('pedalTime', s.pedalTime, s.centreTime, s.steerGrip, tractionLimit, antiLock)
  return words
}

/** The counted lists of VEHICLE: the torque curve, the gears, the reverse gears, the
 *  differentials and the anti-roll bars (`NOT_GIVEN` for the module's own). */
function listWords(s: VehicleSpec) {
  const counted = (items: readonly (readonly number[])[] | null) =>
    items ? [items.length, ...items.flat()] : [NOT_GIVEN]
  const differentials = s.differentials?.map((d) => [
    d.left,
    d.right,
    d.ratio,
    d.split,
    unbounded(d.limitedSlip),
    d.torqueShare,
  ])
  const bars = s.antiRollBars?.map(({ left, right, stiffness }) => [left, right, stiffness])
  return [
    ...counted(s.torqueCurve),
    ...counted(s.gears.map((ratio) => [ratio])),
    ...counted((s.reverseGears ?? [s.reverse]).map((ratio) => [ratio])),
    ...counted(differentials ?? null),
    ...counted(bars ?? null),
  ]
}

/** `vehicle` on the body of engine id `body`, under `id`, as `op` carries it: VEHICLE makes it,
 *  VEHICLE_TUNE sets its live fields in place (`vehicleLayout.ts` VEHICLE_AT). */
function writeMachine(
  writer: CommandWriter,
  op: number,
  id: number,
  body: number,
  vehicle: Vehicle,
) {
  const floats = [
    ...machineWords(vehicle.spec),
    ...listWords(vehicle.spec),
    ...wheelsOf(vehicle).words.flat(),
  ]
  const words = VEHICLE_HEAD_WORDS + floats.length
  writer.put([op, id, VEHICLE[vehicle.kind], body, vehicle.wheels.length, words], floats)
}

/** Makes `vehicle` on the body of engine id `body`, under `id`. */
export const writeVehicle = (writer: CommandWriter, id: number, body: number, vehicle: Vehicle) =>
  writeMachine(writer, OP.vehicle, id, body, vehicle)

/** Sets the live fields of the vehicle made under `id` on `body` to `vehicle`'s own, in place: its
 *  engine, gear and wheels' spin go on. */
export const writeVehicleTune = (
  writer: CommandWriter,
  id: number,
  body: number,
  vehicle: Vehicle,
) => writeMachine(writer, OP.vehicleTune, id, body, vehicle)

/** Takes a vehicle out; its body stays. */
export const writeUnvehicle = (writer: CommandWriter, id: number) =>
  writer.put([OP.unvehicle, id], [])

/** Hands a vehicle its driver's input. */
export function writeDrive(writer: CommandWriter, id: number, { input }: Vehicle) {
  const { throttle, brake, steer, handbrake, gear, clutch } = input
  writer.put([OP.drive, id], [throttle, brake, steer, handbrake ? 1 : 0, gear, clutch])
}
