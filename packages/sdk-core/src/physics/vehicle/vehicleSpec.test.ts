import test from 'node:test'
import assert from 'node:assert/strict'
import { VEHICLE_MASSES, VEHICLE_SPECS } from './vehicleSpec.ts'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { DEG2RAD } from '../../../../math/src/constants.ts'

const specs = Object.entries(VEHICLE_SPECS)

test('every machine is whole: each number set and finite, each list ordered', () => {
  for (const [kind, spec] of specs) {
    for (const [name, value] of Object.entries(spec))
      if (typeof value === 'number') assert.ok(Number.isFinite(value), `${kind} ${name}`)
    assert.ok(
      spec.gears.length > 0 && spec.gears.every((ratio, i) => i === 0 || ratio < spec.gears[i - 1]),
    )
    assert.ok(Object.isFrozen(spec), kind)
  }
  assert.ok(Object.isFrozen(VEHICLE_SPECS))
})

test("every gearbox switches in the physics module's own times, the car keeps its six gears", () => {
  for (const [kind, spec] of specs)
    assert.deepEqual(
      [spec.switchTime, spec.clutchReleaseTime, spec.switchLatency],
      [0.5, 0.3, 0.5],
      kind,
    )
  assert.deepEqual(VEHICLE_SPECS.car.gears, [2.66, 1.78, 1.3, 1, 0.74, 0.5])
})

test('the gearboxes shift down below where an upshift lands, and up below the redline', () => {
  for (const [kind, spec] of specs) {
    const steps = spec.gears.slice(1).map((ratio, i) => ratio / spec.gears[i])
    assert.ok(spec.shiftDownRPM < spec.shiftUpRPM * minOf(steps), `${kind} never hunts`)
    assert.ok(spec.shiftUpRPM < spec.maxRPM, `${kind} redline`)
    assert.ok(spec.idleRPM < spec.shiftDownRPM, `${kind} above idle`)
  }
})

test('each torque curve runs from standstill to the redline, its peak the engine’s', () => {
  for (const [kind, { torqueCurve }] of specs) {
    const rpms = torqueCurve.map(([rpm]) => rpm),
      torques = torqueCurve.map(([, torque]) => torque)
    assert.deepEqual([rpms[0], rpms.at(-1)], [0, 1], kind)
    assert.ok(
      rpms.every((rpm, i) => i === 0 || rpm > rpms[i - 1]),
      `${kind} rising`,
    )
    assert.equal(maxOf(torques), 1, `${kind} peak`)
    assert.ok(
      torques.every((torque) => torque > 0),
      kind,
    )
  }
})

test('every machine is a road vehicle’s: torque per kilogram, final drive, lean', () => {
  // A road machine's peak torque runs from a heavy truck's 0.05 N·m/kg to a sports car's 0.4; its
  // final drive reduces the gearbox's turns by 2 to 10; a street motorcycle leans 30 to 60°.
  for (const [kind, spec] of specs) {
    assert.ok(spec.torquePerKg > 0.05 && spec.torquePerKg < 0.5, `${kind} ${spec.torquePerKg}`)
    assert.ok(spec.finalDrive > 2 && spec.finalDrive < 10, `${kind} ${spec.finalDrive}`)
  }
  const lean = VEHICLE_SPECS.motorcycle.maxLean
  assert.ok(lean > Math.PI / 6 && lean < Math.PI / 3, `${lean} rad`)
})

test("the rest is the physics module's own, the wheels cast as each kind's were", () => {
  for (const [kind, spec] of specs) {
    // The module's `WheelSettingsWV`, `VehicleEngineSettings`, differentials, tracks and lean.
    assert.deepEqual(spec.longitudinalGrip, [
      [0, 0],
      [0.06, 1.2],
      [0.2, 1],
    ])
    assert.deepEqual(
      spec.lateralGrip.map(([angle, friction]) => [Math.round(angle / DEG2RAD), friction]),
      [
        [0, 0],
        [3, 1.2],
        [20, 1],
      ],
    )
    assert.equal(spec.limitedSlip, 1.4, kind)
    assert.deepEqual([spec.trackDamping, spec.leanIntegralDecay, spec.leanSmoothing], [0.5, 4, 0.8])
    assert.deepEqual([spec.maxPitchRollAngle, spec.wheelTestInterval, spec.grip], [Math.PI, 1, 1])
    assert.deepEqual(
      [spec.suspensionDirection, spec.steeringAxis],
      [
        [0, -1, 0],
        [0, 1, 0],
      ],
    )
    assert.deepEqual(spec.wheelSpecs, [])
  }
  const { car, motorcycle, tracked } = VEHICLE_SPECS
  assert.deepEqual(
    [car, motorcycle, tracked].map((s) => [s.wheelCast, s.wheelCastRounding]),
    [
      ['cylinder', 0.1],
      ['cylinder', 1],
      ['ray', 0.1],
    ],
  )
  // A track grips 1 along and 0.5 across (TRACKS), its tyre-less wheels' own.
  assert.deepEqual([tracked.trackGrip, tracked.trackSlide], [1, 0.5])
})

test('the wheels, the engine and what slows a vehicle are a real machine’s', () => {
  const { car, motorcycle, tracked } = VEHICLE_SPECS
  // A 17 to 18-inch car wheel and tyre turn with 0.8 to 1.2 kg·m², a motorcycle's 0.4 to 0.8; their
  // bearings, seals and pads rub with a few N·m, a car tyre rolls at 0.008 to 0.012 of the weight
  // (WHEELS, ROLLING RESISTANCE).
  assert.deepEqual(
    [car, motorcycle].map((s) => [s.wheelInertia, s.wheelDamping, s.rollingResistance]),
    [
      [0.9, 0.04, 0.01],
      [0.6, 0.04, 0.015],
    ],
  )
  // A car's or a motorcycle's engine friction is its closed-throttle braking alone (ENGINE
  // BRAKING): 4 to 4.5 bar of mean effective pressure at the redline, `T = p V / 4π`, on the car's
  // 5.7 litres and the motorcycle's 0.9; the tank's turbine keeps the module's damping.
  assert.deepEqual(
    [car.engineDamping, motorcycle.engineDamping, tracked.engineDamping],
    [0, 0, 0.2],
  )
  const bar = (spec: typeof car, mass: number, litres: number) =>
    (spec.engineBraking * spec.torquePerKg * mass * 4 * Math.PI) / (litres * 1e-3) / 1e5
  const { car: carMass, motorcycle: bikeMass } = VEHICLE_MASSES
  for (const pressure of [bar(car, carMass, 5.7), bar(motorcycle, bikeMass, 0.9)])
    assert.ok(pressure > 4 && pressure < 4.5, `${pressure} bar at the redline`)
  // A drag area of 0.5 to 0.65 m² for a sports car, 0.4 to 0.6 for a street motorcycle and its
  // rider, ½ ρ Cd A / m at ρ 1.2 (AIR DRAG).
  const area = (spec: typeof car, mass: number) => (spec.airDrag * mass) / 0.6
  const [carArea, bikeArea] = [area(car, carMass), area(motorcycle, bikeMass)]
  assert.ok(carArea > 0.5 && carArea < 0.65, `car ${carArea} m²`)
  assert.ok(bikeArea > 0.4 && bikeArea < 0.6, `${bikeArea} m²`)
  // An automatic shifts up at full throttle at the engine's peak power, short of a redline past
  // it (SHIFTS): the car's 5,600 rpm, the motorcycle's 9,000; the turbine's 90 % of its governor.
  assert.deepEqual(
    [car, motorcycle, tracked].map((s) => s.shiftUpRPM),
    [5600, 9000, 3600],
  )
})
