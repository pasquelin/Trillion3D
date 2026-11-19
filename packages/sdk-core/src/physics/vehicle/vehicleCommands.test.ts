import test from 'node:test'
import assert from 'node:assert/strict'
import { CommandWriter } from '../commands.ts'
import { OP } from '../layout.ts'
import { vehicle, type Vehicle } from './vehicle.ts'
import { writeDrive, writeUnvehicle, writeVehicle, writeVehicleTune } from './vehicleCommands.ts'
import {
  DRIVE_WORDS,
  GEARBOX,
  NOT_GIVEN,
  VEHICLE,
  VEHICLE_AT,
  WHEEL_AT,
  WHEEL_CAST,
  WHEEL_ROLE,
} from './vehicleLayout.ts'
import { BIKE, FOUR, HULL, readVehicle, rig, vehicleWords } from './vehicle.fixture.ts'
import { near } from '../../../../math/src/float/near.fixture.ts'

/** A value for each machine word a car reads, all distinct: a swapped or shifted word lands
 *  another's. Named by their word (`VEHICLE_AT`), each the option of the same name. */
const CAR = {
  torquePerKg: 0.31,
  engineInertia: 0.41,
  engineDamping: 0.21,
  clutch: 11,
  switchTime: 0.51,
  clutchReleaseTime: 0.33,
  switchLatency: 0.52,
  finalDrive: 3.41,
  steerTime: 0.26,
  brakeGrip: 0.91,
  antiRoll: 1.1,
  limitedSlip: 1.5,
  centreLimitedSlip: 1.6,
  maxPitchRollAngle: 1.2,
  solverPriority: 7,
  velocitySteps: 12,
  positionSteps: 3,
  wheelTestInterval: 2,
  wheelCastRounding: 0.2,
  rollingResistance: 0.016,
  airDrag: 0.00025,
  engineBraking: 0.32,
  coastBrake: 1.15,
  pedalTime: 0.22,
  centreTime: 0.16,
  steerGrip: 0.81,
  tractionLimit: 0.93,
  antiLock: 0.05,
} as const
/** The engine's speeds, by word and by option. */
const RPM = { idleRpm: 701, maxRpm: 6001, shiftUpRpm: 5001, shiftDownRpm: 2001 } as const
const MOTORCYCLE = {
  maxLean: 0.61,
  leanFrequency: 2.1,
  leanDamping: 1.3,
  leanIntegral: 0.4,
  leanIntegralDecay: 3.1,
  leanSmoothing: 0.7,
} as const
const TRACKED = { trackTurn: 0.55, trackInertia: 51, trackDamping: 0.45, trackBrakeTorque: 9001 }

/** `floats` at each word of `values`, as floats. */
const at = (floats: Float32Array, values: Readonly<Record<string, number>>) =>
  Object.keys(values).map((name) => floats[VEHICLE_AT[name as keyof typeof VEHICLE_AT]])
const asFloats = (values: Readonly<Record<string, number>>) =>
  Object.values(values).map((value) => Math.fround(value))

test('VEHICLE carries its header and its size, then every machine word at its own place', () => {
  const { body, wheels } = rig(FOUR)
  const car = vehicle.car(body, {
    ...{ wheels, ...CAR, gearbox: 'manual', gravity: [0, -3.7, 0.5] },
    ...{ idleRPM: 701, maxRPM: 6001, shiftUpRPM: 5001, shiftDownRPM: 2001 },
  })
  const { words, floats, end } = vehicleWords(car)
  assert.deepEqual([...words.subarray(0, 6)], [OP.vehicle, 9, VEHICLE.car, 3, 4, words.length])
  assert.equal(end, words.length, 'its size is its own')
  assert.deepEqual(at(floats, CAR), asFloats(CAR))
  assert.deepEqual(at(floats, RPM), asFloats(RPM))
  assert.equal(floats[VEHICLE_AT.maxTorque], 0, 'no absolute torque: per kilogram')
  assert.equal(floats[VEHICLE_AT.gearbox], GEARBOX.manual)
  assert.equal(floats[VEHICLE_AT.enabled], 1)
  assert.equal(floats[VEHICLE_AT.wheelCast], WHEEL_CAST.cylinder)
  const gravity = (f: Float32Array) => [...f.subarray(VEHICLE_AT.gravity, VEHICLE_AT.gravity + 4)]
  near(gravity(floats), [1, 0, -3.7, 0.5], 'its own gravity', 1e-6)
  // The world's gravity, an engine's inertia from its torque: the module's own rule.
  const plain = vehicleWords(vehicle.car(body, { wheels })).floats
  assert.deepEqual(gravity(plain), [0, 0, 0, 0])
  assert.equal(plain[VEHICLE_AT.engineInertia], NOT_GIVEN)
  assert.equal(plain[VEHICLE_AT.gearbox], GEARBOX.automatic)
})

test("a motorcycle's lean and a tracked vehicle's tracks at their words, unset ones not given", () => {
  const bike = rig(BIKE)
  const leaning = vehicle.motorcycle(bike.body, { ...bike, ...MOTORCYCLE, leanControl: false })
  const { words, floats: lean } = vehicleWords(leaning)
  assert.equal(words[VEHICLE_AT.kind], VEHICLE.motorcycle)
  assert.deepEqual(at(lean, MOTORCYCLE), asFloats(MOTORCYCLE))
  assert.deepEqual([lean[VEHICLE_AT.leanControl], lean[VEHICLE_AT.leanSteerLimit]], [0, 1])
  assert.deepEqual(
    [lean[VEHICLE_AT.leanStiffness], lean[VEHICLE_AT.leanDampingRate]],
    [NOT_GIVEN, NOT_GIVEN],
  )
  const springs = { leanStiffness: 4000, leanDampingRate: 900 }
  const sprung = vehicleWords(vehicle.motorcycle(bike.body, { ...bike, ...springs })).floats
  assert.deepEqual(at(sprung, springs), [4000, 900])
  const hull = rig(HULL)
  const tracks = { ...TRACKED, sprockets: [4, 5] as const, wheelCast: 'sphere' as const }
  const tank = vehicleWords(vehicle.tracked(hull.body, { ...hull, ...tracks, maxWheelSlope: 1.1 }))
  assert.equal(tank.words[VEHICLE_AT.kind], VEHICLE.tracked)
  assert.deepEqual(at(tank.floats, TRACKED), asFloats(TRACKED))
  const sprockets = tank.floats.subarray(VEHICLE_AT.sprockets, VEHICLE_AT.sprockets + 2)
  assert.deepEqual([...sprockets], [4, 5])
  near([tank.floats[VEHICLE_AT.maxWheelSlope]], [1.1], 'slope', 1e-6)
  assert.equal(tank.floats[VEHICLE_AT.wheelCast], WHEEL_CAST.sphere)
  const own = vehicleWords(vehicle.tracked(hull.body, hull)).floats
  assert.deepEqual(
    [VEHICLE_AT.trackInertia, VEHICLE_AT.trackBrakeTorque, VEHICLE_AT.sprockets].map((w) => own[w]),
    [NOT_GIVEN, NOT_GIVEN, NOT_GIVEN],
  )
  assert.equal(own[VEHICLE_AT.wheelCast], WHEEL_CAST.ray, "a tracked vehicle's own cast")
})

test('the lists follow, each counted: torque curve, gears, reverse gears, differentials, bars', () => {
  const { body, wheels } = rig(FOUR)
  const torqueCurve = Array.from({ length: 16 }, (_, i) => [i / 15, 0.5 + i / 30] as const)
  const gears = Array.from({ length: 16 }, (_, i) => 16 - i)
  const differentials = [
    { left: 2, right: 3, ratio: 3.7, split: 0.4, limitedSlip: 3, torqueShare: 0.75 },
    { left: 0, right: -1, ratio: 3.1, split: 0.5, limitedSlip: 2, torqueShare: 0.25 },
  ]
  const antiRollBars = [{ left: 0, right: 1, stiffness: 12000 }]
  const made = vehicle.car(body, {
    ...{ wheels, torqueCurve, gears, reverseGears: [3.2, 1.4] },
    ...{ differentials, antiRollBars },
  })
  const { lists } = vehicleWords(made)
  near(lists.torqueCurve!.flat(), torqueCurve.flat(), 'torque curve', 1e-6)
  assert.deepEqual(lists.gears!.flat(), gears)
  near(lists.reverseGears!.flat(), [3.2, 1.4], 'reverse', 1e-6)
  near(
    lists.differentials!.flat(),
    differentials.flatMap((d) => [d.left, d.right, d.ratio, d.split, d.limitedSlip, d.torqueShare]),
    'differentials',
    1e-6,
  )
  assert.deepEqual(lists.antiRollBars, [[0, 1, 12000]])
  // Left out, the one reverse of `reverse`; the differentials and bars the module makes.
  const own = vehicleWords(vehicle.car(body, { wheels, reverse: 2.5 })).lists
  assert.deepEqual([own.reverseGears, own.differentials, own.antiRollBars], [[[2.5]], null, null])
})

test('each wheel carries its fields, the vehicle’s or its own, then its grip points', () => {
  const { body, wheels } = rig(FOUR)
  const longitudinalGrip = [
    [0, 0],
    [0.1, 0.9],
  ] as const
  const made = vehicle.car(body, {
    ...{ wheels, camber: 0.02, grip: 0.8, suspensionForcePoint: [0, 0.1, 0] },
    wheelSpecs: [
      {},
      {},
      { grip: 0.5, maxSteerAngle: -0.1, suspensionStiffness: 30000, suspensionDampingRate: 2000 },
      { longitudinalGrip, handbrakeTorque: 900, brakeTorque: 1200 },
    ],
  })
  const front = vehicleWords(made).wheels[0]
  near(front.slice(0, 6), [-0.8, -0.3, -1.25, 0.3, 0.2, WHEEL_ROLE.steers], 'first wheel', 1e-6)
  near([front[WHEEL_AT.camber], front[WHEEL_AT.grip]], [0.02, 0.8], 'vehicle-wide', 1e-6)
  const push = WHEEL_AT.suspensionForcePoint
  near(front.slice(push, push + 4), [1, 0, 0.1, 0], 'where it pushes', 1e-6)
  assert.deepEqual(
    [WHEEL_AT.suspensionStiffness, WHEEL_AT.brakeTorque].map((w) => front[w]),
    [NOT_GIVEN, NOT_GIVEN],
  )
  assert.equal(front[WHEEL_AT.handbrakeTorque], 0, 'a front wheel takes no handbrake')
  const [, , rear, last] = vehicleWords(made).wheels
  near(
    [WHEEL_AT.grip, WHEEL_AT.maxSteerAngle, WHEEL_AT.suspensionStiffness].map((w) => rear[w]),
    [0.5, -0.1, 30000],
    'its own',
    1e-6,
  )
  assert.equal(rear[WHEEL_AT.handbrakeTorque], NOT_GIVEN, "a rear wheel's, the module's rule")
  assert.deepEqual([last[WHEEL_AT.handbrakeTorque], last[WHEEL_AT.brakeTorque]], [900, 1200])
  assert.deepEqual([last[WHEEL_AT.longitudinalGrip], last[WHEEL_AT.lateralGrip]], [2, 3])
  near(last.slice(-10, -6), longitudinalGrip.flat(), 'its own longitudinal grip', 1e-6)
})

test('a limit of none, `null` as a JSON spec writes it, reaches the module as no bound', () => {
  // No JSON writes `Infinity`: a scene's or a tool's spec says none by `null`, which was refused,
  // and the anti-lock's taken and written as `NOT_GIVEN` (−1), a slip below every tyre's.
  const { body, wheels } = rig(FOUR)
  const none = JSON.parse(
    '{"limitedSlip": null, "centreLimitedSlip": null, "tractionLimit": null, "antiLock": null}',
  )
  const { floats } = vehicleWords(vehicle.car(body, { wheels, ...none }))
  const words = (['limitedSlip', 'centreLimitedSlip', 'tractionLimit', 'antiLock'] as const).map(
    (name) => floats[VEHICLE_AT[name]],
  )
  assert.deepEqual(words, [Infinity, Infinity, Infinity, Infinity])
  const open = JSON.parse(
    '[{"left": 2, "right": 3, "ratio": 3, "split": 0.5, "limitedSlip": null, "torqueShare": 1}]',
  )
  const { lists } = vehicleWords(vehicle.car(body, { wheels, differentials: open }))
  assert.deepEqual(lists.differentials, [[2, 3, 3, 0.5, Infinity, 1]])
})

test('VEHICLE_TUNE is the very VEHICLE of the vehicle as it stands, under its own op', () => {
  const { body, wheels } = rig(FOUR)
  const made = vehicle.car(body, { wheels, grip: 0.6 })
  const [built, tuned] = [writeVehicle, writeVehicleTune].map((write) => {
    const writer = new CommandWriter()
    write(writer, 9, 3, made)
    return writer.take()
  })
  assert.equal(tuned[0], OP.vehicleTune)
  assert.deepEqual([...tuned.subarray(1)], [...built.subarray(1)])
  assert.equal(readVehicle(tuned).end, tuned.length)
})

test('UNVEHICLE names the vehicle; DRIVE carries the pedals, the wheel, the handbrake and the gear', () => {
  const writer = new CommandWriter()
  writeUnvehicle(writer, 7)
  for (const handbrake of [false, true])
    writeDrive(writer, 9, {
      input: { throttle: 0.25, brake: 0.5, steer: -0.75, handbrake, gear: -1, clutch: 0.5 },
    } as Vehicle)
  const words = writer.take(),
    floats = new Float32Array(words.buffer)
  assert.equal(words.length, 2 + 2 * DRIVE_WORDS)
  assert.deepEqual([...words.subarray(0, 2)], [OP.unvehicle, 7])
  for (const [start, handbrake] of [
    [2, 0],
    [2 + DRIVE_WORDS, 1],
  ]) {
    assert.deepEqual([...words.subarray(start, start + 2)], [OP.drive, 9])
    assert.deepEqual(
      [...floats.subarray(start + 2, start + DRIVE_WORDS)],
      [0.25, 0.5, -0.75, handbrake, -1, 0.5],
    )
  }
})
