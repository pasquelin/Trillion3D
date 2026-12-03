// What every new part of a vehicle refuses, by name, before a word reaches the module: the
// physics module's own bounds (`vehicleRefusals.ts`), each value given alone on a vehicle that
// takes every other default.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from '../../world/object/object3d.ts'
import { vehicle, type VehicleKind } from './vehicle.ts'
import type { VehicleSpec } from './vehicleSpec.ts'
import { VEHICLE_LIST_LIMITS } from './vehicleListLimits.ts'
import type { VehicleDifferential } from './vehicleSpecParts.ts'
import { BIKE, FOUR, HULL, rig } from './vehicle.fixture.ts'
import { HALF_PI } from '../../../../math/src/constants.ts'

const RIGS = { car: FOUR, motorcycle: BIKE, tracked: HULL }
/** A `kind` on its fixture's wheels, made with `options`. */
const make = (kind: VehicleKind, options: Partial<VehicleSpec>) => () => {
  const { body, wheels } = rig(RIGS[kind])
  return vehicle[kind](body, { wheels, ...options })
}
const refused = (kind: VehicleKind, options: Partial<VehicleSpec>, why: RegExp) =>
  assert.throws(make(kind, options), (error: unknown) => {
    assert.ok(error instanceof RangeError, String(error))
    assert.match(error.message, why)
    return true
  })
const taken = (kind: VehicleKind, options: Partial<VehicleSpec>) =>
  assert.doesNotThrow(make(kind, options))

test('two ways to give one value are refused together, each alone taken', () => {
  refused('car', { reverseGears: [3], reverse: 2 }, /reverse or reverseGears, not both/)
  refused('car', { antiRollBars: [], antiRoll: 1 }, /antiRoll or antiRollBars, not both/)
  const differentials = [
    { left: 2, right: 3, ratio: 3, split: 0.5, limitedSlip: 2, torqueShare: 1 },
  ]
  for (const beside of [{ drive: 'all' }, { limitedSlip: 2 }, { finalDrive: 3 }] as const)
    refused('car', { differentials, ...beside }, /or differentials, not both/)
  const lean = { leanStiffness: 4000, leanDampingRate: 900 },
    spring = { suspensionStiffness: 3e4, suspensionDampingRate: 2e3 }
  refused('motorcycle', { ...lean, leanFrequency: 2 }, /leanFrequency or leanStiffness/)
  refused('car', { ...spring, suspensionFrequency: 2 }, /suspensionFrequency or suspensionStiff/)
  refused('car', { suspensionStiffness: 3e4 }, /suspensionStiffness and suspensionDampingRate/)
  refused('motorcycle', { leanStiffness: 4000 }, /leanStiffness and leanDampingRate together/)
  taken('car', { differentials, reverseGears: [3, 2], antiRollBars: [] })
  taken('car', spring)
  taken('motorcycle', lean)
})

test('differentials and bars on wheels that stand, their shares whole, the module’s bounds', () => {
  const one: VehicleDifferential = {
    ...{ left: 2, right: 3, ratio: 3, split: 0.5, limitedSlip: null, torqueShare: 1 },
  }
  const refusedDiff = (change: Partial<typeof one>, why: RegExp) =>
    refused('car', { differentials: [{ ...one, ...change }] }, why)
  refusedDiff({ left: -1, right: -1 }, /on a wheel or two/)
  refusedDiff({ right: 4 }, /on a wheel or two/)
  // One wheel on both sides, or a wheel in two differentials: the module braked it by its own
  // limited slip, or kept the last differential that held it.
  refusedDiff({ left: 2, right: 2 }, /not on one wheel twice/)
  const front = { ...one, left: 0, right: 1, torqueShare: 0.5 }
  refused(
    'car',
    { differentials: [front, { ...one, left: 1, torqueShare: 0.5 }] },
    /wheel 1 in one differential, not two/,
  )
  refused(
    'car',
    {
      differentials: [
        { ...one, torqueShare: 0.5 },
        { ...front, right: 3 },
      ],
    },
    /wheel 3 in one differential, not two/,
  )
  taken('car', { differentials: [front, { ...one, torqueShare: 0.5 }] })
  refusedDiff({ ratio: 0 }, /ratio above 0/)
  refusedDiff({ split: 1.5 }, /split in \[0, 1\]/)
  refusedDiff({ limitedSlip: 1 }, /limitedSlip above 1/)
  refusedDiff({ limitedSlip: Infinity }, /limitedSlip above 1 and finite, null for none/)
  refusedDiff({ torqueShare: 0.5 }, /torqueShare summing to 1/)
  refused('car', { differentials: new Array(9).fill(one) }, /up to 8 differentials/)
  taken('car', { differentials: [one] })
  taken('car', { differentials: [{ ...one, left: -1 }] })
  const bar = { left: 0, right: 1, stiffness: 1e4 }
  refused('car', { antiRollBars: [{ ...bar, right: 0 }] }, /antiRollBars on two wheels/)
  refused('car', { antiRollBars: [{ ...bar, stiffness: -1 }] }, /a stiffness of 0 or above/)
  refused('car', { antiRollBars: new Array(9).fill(bar) }, /up to 8 antiRollBars/)
  taken('car', { antiRollBars: [bar, { left: 2, right: 3, stiffness: 0 }] })
})

test('each list is refused past the bound its table publishes (VEHICLE_LIST_LIMITS)', () => {
  const limits = VEHICLE_LIST_LIMITS
  const past = (name: keyof typeof limits, item: unknown) =>
    ({ [name]: new Array(limits[name] + 1).fill(item) }) as Partial<VehicleSpec>
  refused('car', past('torqueCurve', [0, 1]), new RegExp(`1 to ${limits.torqueCurve} torque`))
  refused('car', past('gears', 1), new RegExp(`1 to ${limits.gears} gears`))
  refused('car', past('reverseGears', 1), new RegExp(`1 to ${limits.reverseGears} reverseGears`))
  const one = { left: 2, right: 3 }
  refused('car', past('differentials', one), new RegExp(`up to ${limits.differentials} diff`))
  refused('car', past('antiRollBars', one), new RegExp(`up to ${limits.antiRollBars} antiRoll`))
  for (const name of ['longitudinalGrip', 'lateralGrip'] as const)
    refused('car', past(name, [0, 1]), new RegExp(`${name} of 1 to ${limits[name]} points`))
})

test('how the vehicle is held, solved and cast: within the module’s ranges', () => {
  refused('car', { maxPitchRollAngle: 0 }, /maxPitchRollAngle in \(0, π\]/)
  refused('car', { maxPitchRollAngle: 4 }, /maxPitchRollAngle/)
  refused('car', { solverPriority: 1.5 }, /solverPriority, a whole number/)
  for (const name of ['velocitySteps', 'positionSteps', 'wheelTestInterval'] as const)
    refused('car', { [name]: 256 }, new RegExp(`${name}, a whole number from 0 to 255`))
  refused('car', { wheelCastRounding: 1.5 }, /wheelCastRounding in \[0, 1\]/)
  const steep = HALF_PI + 0.01
  refused('car', { wheelCast: 'ray', maxWheelSlope: steep }, /maxWheelSlope in \(0, π\/2\]/)
  refused('car', { maxWheelSlope: 1 }, /^A car: no maxWheelSlope: \w/)
  refused('car', { wheelCast: 'sphere', wheelCastRounding: 0.5 }, /^A car: no wheelCastRounding/)
  refused('car', { gravity: [0, Number.NaN, 0] }, /finite gravity/)
  refused('car', { limitedSlip: 1 }, /limitedSlip above 1/)
  refused('car', { centreLimitedSlip: Infinity }, /centreLimitedSlip above 1 and finite/)
  taken('car', { limitedSlip: null, centreLimitedSlip: null })
  refused('car', { engineInertia: 0 }, /engineInertia above 0/)
  refused('car', { gears: new Array(17).fill(1) }, /1 to 16 gears/)
  refused('car', { reverseGears: [] }, /1 to 16 reverseGears/)
  refused('car', { reverseGears: [2, 0] }, /reverseGears above 0/)
  taken('car', { maxPitchRollAngle: Math.PI, solverPriority: 3, velocitySteps: 255 })
  taken('car', { wheelCast: 'ray', maxWheelSlope: HALF_PI, gravity: [0, -1.6, 0] })
  taken('tracked', { wheelCast: 'cylinder', wheelCastRounding: 1, wheelTestInterval: 0 })
})

test("a motorcycle's lean and a tracked vehicle's tracks, within their bounds", () => {
  refused('motorcycle', { maxLean: HALF_PI }, /maxLean in \(0, π\/2\)/)
  refused('motorcycle', { leanFrequency: 0 }, /leanFrequency above 0/)
  refused('motorcycle', { leanSmoothing: 1 }, /leanSmoothing in \[0, 1\)/)
  refused('motorcycle', { leanIntegral: -1 }, /leanIntegral of 0 or above/)
  refused('tracked', { sprockets: [5, 4] }, /sprockets, a left wheel then a right one/)
  refused('tracked', { sprockets: [0, 6] }, /sprockets/)
  refused('tracked', { trackInertia: 0 }, /trackInertia above 0/)
  refused('tracked', { trackBrakeTorque: -1 }, /trackBrakeTorque of 0 or above/)
  taken('motorcycle', { leanSmoothing: 0, leanIntegral: 2, leanControl: false })
  taken('tracked', { sprockets: [0, 1], trackInertia: 30, trackBrakeTorque: 0 })
})

test("each wheel's fields within the module's bounds, a wheel's own named by its wheel", () => {
  refused('car', { suspensionDirection: [0, 1, 0] }, /suspensionDirection pointing down/)
  refused('car', { steeringAxis: [0, -1, 0] }, /steeringAxis pointing up/)
  refused('car', { camber: HALF_PI }, /camber in \(−π\/2, π\/2\)/)
  refused('car', { wheelInertia: 0 }, /wheelInertia above 0/)
  refused('car', { grip: -0.1 }, /grip of 0 or above/)
  refused('car', { brakeTorque: -1 }, /brakeTorque of 0 or above/)
  refused('car', { suspensionPreload: -0.01 }, /suspensionPreload of 0 or above/)
  for (const curve of [
    [],
    [
      [0.2, 1],
      [0.1, 1],
    ],
    [[0, -1]],
    new Array(9).fill([0, 1]),
  ])
    refused('car', { longitudinalGrip: curve as [number, number][] }, /longitudinalGrip of 1 to 8/)
  // Preloaded, a spring rests less sagged: a travel shorter than the sag is then enough.
  taken('car', { suspensionFrequency: 0.8, suspensionTravel: 0.3, suspensionPreload: 0.1 })
  refused('car', { wheelSpecs: [{}, {}, { grip: -1 }] }, /^A car: wheel 2: a grip of 0 or above/)
  refused('car', { wheelSpecs: [{ maxSteerAngle: 2 }] }, /wheel 0: a maxSteerAngle in \[−π\/2/)
  refused('tracked', { wheelSpecs: [{ wheelInertia: 1 }] }, /^A tracked: wheel 0: no wheelInertia/)
  refused('car', { wheelSpecs: new Array(5).fill({}) }, /no more wheelSpecs than wheels/)
  const spring = { suspensionStiffness: 3e4, suspensionDampingRate: 2e3 }
  refused(
    'car',
    { ...spring, wheelSpecs: [{ suspensionFrequency: 2 }] },
    /wheel 0: suspensionFrequency or suspensionStiffness, not both/,
  )
  const byFrequency = { suspensionStiffness: null, suspensionDampingRate: null }
  taken('car', { ...spring, wheelSpecs: [{ ...byFrequency, suspensionFrequency: 2 }] })
  taken('tracked', { trackGrip: 0, wheelSpecs: [{ trackSlide: 2 }, {}, {}, {}, {}, {}] })
  taken('car', { wheelSpecs: [{ maxSteerAngle: -HALF_PI }, {}, { lateralGrip: [[0, 1]] }] })
})

test('a wheel with no geometry is a wheel once its own sizes are given, whatever the vehicle’s', () => {
  const { body, wheels } = rig(FOUR)
  const hubs = wheels.map((wheel) => {
    const hub = new Group()
    hub.position.copy(wheel.position)
    body.add(hub)
    return hub
  })
  const own = { wheelRadius: 0.3, wheelWidth: 0.2 }
  assert.doesNotThrow(() => vehicle.car(body, { wheels: hubs, wheelSpecs: hubs.map(() => own) }))
  assert.throws(
    () => vehicle.car(body, { wheels: hubs, wheelSpecs: [own, own, own] }),
    /a wheel has no bounds/,
  )
})

test('what slows a vehicle, its pedals, its wheel and its grips: 0 and up, the traction limit above 0, the anti-lock 0 and up', () => {
  // Written out, not read from the module under test: a field dropped from its list would lose
  // its refusal and this test of it together.
  for (const name of [
    'rollingResistance',
    'airDrag',
    'engineBraking',
    'coastBrake',
    'pedalTime',
    'centreTime',
    'steerGrip',
  ] as const) {
    refused('car', { [name]: -0.1 }, new RegExp(`a ${name} of 0 or above`))
    refused('car', { [name]: Infinity }, new RegExp(`a ${name} of 0 or above`))
    taken('car', { [name]: 0 })
  }
  // None is `null`, as a scene's or a tool's JSON writes it: `Infinity` it cannot write.
  refused('car', { tractionLimit: 0 }, /a tractionLimit above 0 and finite, null for none/)
  refused('car', { tractionLimit: Infinity }, /a tractionLimit above 0 and finite/)
  taken('car', { tractionLimit: null })
  taken('motorcycle', { tractionLimit: 0.5, pedalTime: 0, coastBrake: 0 })
  refused('car', { antiLock: -0.01 }, /an antiLock of 0 or above and finite, null for none/)
  refused('car', { antiLock: NaN }, /an antiLock of 0 or above/)
  refused('car', { antiLock: Infinity }, /an antiLock of 0 or above and finite/)
  taken('car', { antiLock: 0 })
  taken('motorcycle', { antiLock: null })
  taken('tracked', { engineBraking: 0, airDrag: 0, centreTime: 0 })
})

test('what its tyres mark the ground with: an object of known fields, each within its bounds', () => {
  refused('car', { marks: 3 as never }, /^A car: marks is an object/)
  refused('car', { marks: null as never }, /marks is an object/)
  refused('car', { marks: { width: 1 } as never }, /marks has no field width/)
  refused('car', { marks: { enabled: 1 as never } }, /marks\.enabled is a boolean/)
  refused('car', { marks: { slideStart: -1 } }, /marks\.slideStart is at least 0 and below/)
  refused('car', { marks: { slideStart: 7 } }, /below marks\.slideFull/)
  refused('car', { marks: { slideFull: Infinity } }, /a finite number/)
  refused('car', { marks: { loadRest: 0 } }, /marks\.loadRest is above 0, or null/)
  refused('car', { marks: { contactWidth: 0 } }, /marks\.contactWidth lies in \(0, 1\]/)
  refused('car', { marks: { contactWidth: 1.01 } }, /marks\.contactWidth/)
  refused('tracked', { marks: { treadPitch: -0.1 } }, /marks\.treadPitch is above 0, or null/)
  taken('car', { marks: {} })
  taken('car', { marks: { enabled: false, slideStart: 0, slideFull: 0.1, contactWidth: 1 } })
  taken('motorcycle', { marks: { loadRest: null, treadPitch: null } })
  taken('tracked', { marks: { loadRest: 4000, treadPitch: 0.2 } })
})
