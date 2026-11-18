// Every field of a vehicle's spec set while it drives (`vehicle.set`) is sent in place — one
// VEHICLE_TUNE, the vehicle kept under its id — and changes how it drives: against the same drive
// given a tune that changes nothing, its body, engine and wheels end elsewhere, where a field the
// module let lie would leave the run the unchanged tune's, bit for bit. Each row sets one field,
// or one pair given together, where the drive shows it: a ramp for the steepest ground a ray
// stands on, a towed crate for the solver's order and position steps, early shifts for the
// gearbox's timings, a reverse for the reverse gears, a hop for a lean's sum fading off the
// ground, a release coasting for a coasting brake. Every field of `VehicleSpec` but those that
// make the vehicle again has its row.
// Needs the module built with the vehicle sources (layout 34).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEG2RAD } from '../../../../math/src/constants.ts'
import { joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import { OP } from '../../../../sdk-core/src/physics/layout.ts'
import type {
  VehicleKind,
  VehicleOptions,
} from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import { VEHICLE_AT } from '../../../../sdk-core/src/physics/vehicle/vehicleLayout.ts'
import {
  VEHICLE_SPECS,
  type VehicleSpec,
} from '../../../../sdk-core/src/physics/vehicle/vehicleSpec.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { MACHINES, sent, vehicleRig, type VehicleRig } from './vehicles.fixture.ts'

/** A field set live, on a vehicle of `kind` made with `options` — its tune's and the unchanged
 *  one's —, on flat stone or on stone with a ramp ahead or a crate in tow, driven forward or
 *  `backward`. */
interface Row {
  kind: VehicleKind
  set: Partial<VehicleSpec>
  options?: Partial<VehicleOptions>
  ground?: 'ramp' | 'towed'
  backward?: boolean
}
const row =
  (kind: VehicleKind) =>
  (set: Partial<VehicleSpec>, more: Omit<Row, 'kind' | 'set'> = {}): Row => ({ kind, set, ...more })
const [car, bike, hull] = [row('car'), row('motorcycle'), row('tracked')]
/** A gearbox that shifts up from 1,200 rpm, half a second or so into the drive, at a torque that
 *  spins no wheel (the module shifts up only while none spins); `SHIFTING`'s gears so close that
 *  each shift leaves it past 1,200 rpm: it shifts again as soon as its timings let it. */
const EARLY = { maxTorque: 200, shiftUpRPM: 1200, shiftDownRPM: 800 }
const SHIFTING = { options: { ...EARLY, gears: [2.66, 2.6, 2.55, 2.5, 2.45, 2.4] } }
/** A flat torque curve, and tyres that grip less along and across themselves. */
const FLAT: VehicleSpec['torqueCurve'] = [
  [0, 1],
  [1, 1],
]
const ALONG: VehicleSpec['longitudinalGrip'] = [
  [0, 0],
  [0.1, 0.8],
  [0.3, 0.7],
]
const ACROSS: VehicleSpec['lateralGrip'] = [
  [0, 0],
  [0.1, 0.8],
  [0.4, 0.7],
]

const ROWS: readonly Row[] = [
  // How the module holds and solves the vehicle, and casts its wheels.
  car({ maxPitchRollAngle: 0.01 }),
  car({ enabled: false }),
  car({ solverPriority: 1 }, { ground: 'towed' }),
  car({ velocitySteps: 30 }),
  car({ positionSteps: 8 }, { ground: 'towed' }),
  car({ wheelTestInterval: 3 }),
  car({ wheelCast: 'ray' }),
  car({ wheelCastRounding: 0.6 }),
  car({ maxWheelSlope: 10 * DEG2RAD }, { options: { wheelCast: 'ray' }, ground: 'ramp' }),
  car({ gravity: [0, -5, 0] }),
  // The engine and the gearbox.
  car({ torquePerKg: 0.2 }),
  car({ maxTorque: 300 }),
  car({ idleRPM: 2500 }),
  car({ maxRPM: 5800 }),
  car({ torqueCurve: FLAT }),
  car({ engineInertia: 0.05 }),
  car({ engineDamping: 2 }),
  car({ gearbox: 'manual' }),
  car({ gears: [3.2, 2.2, 1.6, 1.2, 0.9, 0.6] }),
  car({ reverse: 4 }, { backward: true }),
  car({ reverseGears: [5] }, { backward: true }),
  car({ finalDrive: 4.5 }),
  car({ shiftUpRPM: EARLY.shiftUpRPM }, { options: { maxTorque: 200, shiftDownRPM: 800 } }),
  car({ shiftDownRPM: 2000 }),
  car({ switchTime: 0.1 }, SHIFTING),
  car({ clutchReleaseTime: 0.05 }, SHIFTING),
  car({ switchLatency: 0.1 }, SHIFTING),
  car({ clutch: 3 }),
  // The steering, brakes, driven wheels, differentials and bars.
  car({ turnRadius: 8 }),
  car({ maxSteerAngle: 0.2 }),
  car({ steerTime: 1 }),
  car({ brakeGrip: 0.5 }),
  car({ drive: 'all' }),
  car({
    differentials: [
      { left: 2, right: 3, ratio: 3.42, split: 0.3, limitedSlip: 1.4, torqueShare: 1 },
    ],
  }),
  car({ limitedSlip: 1.05 }),
  car({ centreLimitedSlip: 1.01 }, { options: { drive: 'all' } }),
  car({ antiRoll: 2 }),
  car({ antiRollBars: [{ left: 0, right: 1, stiffness: 50000 }] }),
  // What slows it, its pedals and its wheel, its steering's and its throttle's grip.
  car({ rollingResistance: 0.1 }),
  car({ airDrag: 0.01 }),
  car({ engineBraking: 1 }),
  car({ coastBrake: 4 }),
  car({ pedalTime: 1 }),
  car({ centreTime: 1 }),
  car({ steerGrip: 0.2 }),
  car({ tractionLimit: 0.3 }),
  // Brakes past the tyres' grip, which the anti-lock holds to it: none, they lock. The drive brakes
  // below 7 m/s, where the anti-lock once handed the whole brake: it acts down to a walk.
  car({ antiLock: Infinity }, { options: { brakeGrip: 2 } }),
  // Each wheel.
  car({ suspensionFrequency: 2.5 }),
  car({ suspensionDamping: 0.2 }),
  car({ suspensionStiffness: 40000, suspensionDampingRate: 3000 }),
  car({ suspensionPreload: 0.05 }),
  car({ suspensionForcePoint: [0, -0.3, 0] }),
  car({ steeringAxis: [0.2, 1, 0] }),
  car({ camber: 0.05 }),
  car({ toe: 0.02 }),
  car({ brakeTorque: 300 }),
  car({ handbrakeTorque: 100 }),
  car({ wheelInertia: 3 }),
  car({ wheelDamping: 2 }),
  car({ longitudinalGrip: ALONG }),
  car({ lateralGrip: ACROSS }),
  car({ grip: 0.5 }),
  car({ wheelSpecs: [{ grip: 0.3 }] }),
  // A motorcycle's lean.
  bike({ maxLean: 0.15 }),
  bike({ leanFrequency: 3 }),
  bike({ leanDamping: 0.3 }),
  bike({ leanStiffness: 3000, leanDampingRate: 200 }),
  bike({ leanIntegral: 3 }),
  bike({ leanIntegralDecay: 0 }, { options: { leanIntegral: 3 } }),
  bike({ leanSmoothing: 0.2 }),
  bike({ leanControl: false }),
  bike({ leanSteerLimit: false }),
  // A tracked vehicle's tracks.
  hull({ trackTurn: 0.3 }),
  hull({ trackGrip: 2 }),
  hull({ trackSlide: 1 }),
  hull({ trackInertia: 1000 }),
  hull({ trackDamping: 2 }),
  hull({ trackBrakeTorque: 1e5 }),
]
/** The fields a row sets, named. */
const fields = (row: Row) => Object.keys(row.set).join(' and ')

/** A 20° ramp of stone ahead of the vehicle, the near edge of its top on the ground 6 m ahead. */
function addRamp(rig: VehicleRig) {
  const tilt = 20 * DEG2RAD,
    [half, length] = [0.25, 5]
  const stone = new Material('meshStandard', { physics: 'stone' })
  const ramp = new Mesh(box(4, 2 * half, 2 * length), stone)
  ramp.rotation.x = tilt
  const [sin, cos] = [Math.sin(tilt), Math.cos(tilt)]
  ramp.position.set(0, length * sin - half * cos, -6 - half * sin - length * cos)
  ramp.physics = 'static'
  rig.scene.add(ramp)
}

/** Drives forward, `tune` half a second in, then turns at full lock — past 7 m/s, faster than a
 *  motorcycle's lean lets it steer so far —, hops off the ground, brakes, and lets go, coasting. */
function forward(rig: VehicleRig, kind: VehicleKind, tune: () => void) {
  rig.hold({ throttle: 1 }, 0.5)
  tune()
  rig.hold({ throttle: 1 }, 1.5)
  rig.hold({ throttle: 0.5, steer: 1 }, 0.6)
  // Lifted at 3 m/s: off the ground for half a second.
  rig.writer.impulse(rig.body.physics!._index, [0, 3 * MACHINES[kind].mass, 0])
  rig.hold({ throttle: 0.5, steer: 1 }, 0.6)
  rig.hold({ brake: 1, handbrake: true, steer: 0.3 }, 0.6)
  // Let go, out of gear once braked: a coasting brake shows here.
  rig.hold({}, 1)
}

/**
 * `row`'s vehicle driven, `set` set live on it (at a standstill, before backing up; half a second
 * into a forward drive): its body's pose, its speed, engine and gear, and each wheel's state at
 * the end. The set is asserted one VEHICLE_TUNE, the vehicle never made again.
 */
async function drive(row: Row, set: Partial<VehicleSpec>) {
  const rig = await vehicleRig(row.kind, row.options)
  if (row.ground === 'ramp') addRamp(rig)
  // A rod made after the vehicle: a second constraint on its body, solved after it.
  if (row.ground === 'towed') rig.wanted.add(joint.distance(rig.body, rig.cube(0, 0.5, 4.5)))
  const id = rig.vehicle._id
  const tune = () => {
    rig.vehicle.set(set)
    const words = sent(rig)
    const head = [words[0], words[VEHICLE_AT.words]]
    assert.deepEqual(head, [OP.vehicleTune, words.length], `${fields(row)}: one VEHICLE_TUNE`)
  }
  if (!row.backward) forward(rig, row.kind, tune)
  else {
    tune()
    rig.hold({ brake: 1 }, 1.5)
    rig.hold({ brake: 1, steer: 0.5 }, 0.5)
  }
  assert.equal(rig.vehicle._id, id, `${fields(row)}: the vehicle is never made again`)
  const { speed, rpm, gear, wheelStates } = rig.vehicle
  const wheels = wheelStates.flatMap((w) => [
    ...[Number(w.onGround), w.compression, w.longitudinalSlip, w.lateralSlip, w.angularVelocity],
    ...w.contactPoint.toArray(),
  ])
  return [...rig.at(rig.body), ...rig.turn(rig.body), speed, rpm, gear, ...wheels]
}

for (const kind of ['car', 'motorcycle', 'tracked'] as const)
  test(`every live field of a ${kind} set while it drives is sent in place and changes its drive`, async () => {
    /** The drive given a tune that changes nothing, for each vehicle, ground and way. */
    const unchanged = new Map<string, number[]>()
    for (const row of ROWS.filter((r) => r.kind === kind)) {
      const key = JSON.stringify([row.options, row.ground, row.backward])
      if (!unchanged.has(key)) unchanged.set(key, await drive(row, {}))
      const tuned = await drive(row, row.set)
      assert.notDeepEqual(tuned, unchanged.get(key), `${fields(row)} changed nothing`)
    }
  })

test('every field but those that make the vehicle again has its row (no module)', () => {
  // A wheel's size, travel and axis of travel, and the sprockets (`vehicle.ts` REBUILT).
  const rebuilt = ['suspensionTravel', 'suspensionDirection', 'wheelRadius', 'wheelWidth']
  const made = new Set([...rebuilt, 'sprockets'])
  const live = Object.keys(VEHICLE_SPECS.car).filter((name) => !made.has(name))
  const rowed = new Set(ROWS.flatMap((row) => Object.keys(row.set)))
  assert.deepEqual([...rowed].sort(), live.sort())
})
