// The kit's car braked flat out on the committed module (`vehicleSpec.ts` ANTI-LOCK,
// `vehicleDrive.cpp` stepDrivetrain, antiLockAim): under its anti-lock no wheel locks down to a
// walking pace, from 90 km/h as from 8 m/s — below the 7 m/s where the module's brakes alone lock
// a wheel braked at its tyre's grip within a step —, it steers as it stops, and in no more ground
// than on locked tyres; each tyre, the driven ones its automatic gearbox's clutch ties to the
// engine too, is held near its peak's slip; without it brakes past its front tyres' grip lock
// them, and on locked tyres it steers nothing, each sliding against its slide (`vehicles.cpp`
// slideGrip). Braked to a stop on a slope it parks and stays where it stopped; its handbrake
// still locks its rear wheels.
// Needs the module built with the vehicle sources (layout 35).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEG2RAD } from '../../../../math/src/constants.ts'
import { mean } from '../../../../math/src/scalar/quantile.ts'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import type {
  VehicleInput,
  VehicleOptions,
} from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { jointRig, type Rig } from '../joints/joints.fixture.ts'
import { MACHINES, placeVehicle, RELEASED, turnOf, vehicleRig } from './vehicles.fixture.ts'

/** The speeds the car is braked from, m/s: 90 km/h, and 8 m/s — below some 7 m/s a wheel braked
 *  at its tyre's grip was locked within a step by the module's brakes (`vehicleSpec.ts`
 *  ANTI-LOCK). */
const FROM = 25,
  SLOW = 8
/** Past this speed, m/s, the module's brakes bring a rolling wheel to a lock over steps, not
 *  within one: a wheel locked there without the anti-lock is one its brake slowed past its grip. */
const FAST = 10
/** Past this speed of the car, m/s, no wheel the anti-lock brakes is locked: a walking pace —
 *  1 m/s under the wheel, below which the whole brake holds it — and a margin for a wheel slower
 *  than the body in a turn. */
const WALK = 1.5
/** The anti-lock off. */
const LOCKING: Partial<VehicleOptions> = { antiLock: Infinity }

/**
 * A car of `options` driven to `from` m/s, then braked flat out with `input` until it stands: the
 * ground it covered, the yaw it turned, and of its steps past `past` m/s, those where some wheel
 * and those where both front wheels turned their rims at less than a tenth of the car's speed —
 * locked —, and from its fifth of a second on, the pedal pressed, the slips its front tyres and its
 * rear ones met, and the gears it was in. `centred`: from the step both front wheels are first
 * locked, the wheel let go back to the centre.
 */
async function stop(
  options: Partial<VehicleOptions>,
  input: Partial<VehicleInput>,
  from = FROM,
  past = WALK,
  centred = false,
) {
  const rig = await vehicleRig('car', options)
  for (let s = 0; s < 20 * 60 && rig.vehicle.speed < from; s++)
    rig.hold({ throttle: 1 }, PHYSICS_STEP)
  assert.ok(rig.vehicle.speed >= from, `reaches ${from} m/s: ${rig.vehicle.speed} m/s`)
  const radius = MACHINES.car.radius
  let [at, yaw] = [rig.at(rig.body), rig.yaw(rig.body)]
  let [covered, turned, some, front, fast] = [0, 0, 0, 0, 0]
  const [ahead, behind, gears]: number[][] = [[], [], []]
  let steering = input
  for (let s = 0; s < 15 * 60; s++) {
    rig.hold({ ...steering, brake: 1 }, PHYSICS_STEP)
    const [now, nowYaw] = [rig.at(rig.body), rig.yaw(rig.body)]
    const step = Math.hypot(now[0] - at[0], now[2] - at[2])
    covered += step
    turned += turnOf(yaw, nowYaw)
    ;[at, yaw] = [now, nowYaw]
    const speed = step / PHYSICS_STEP
    // Stood still: from here the brake pedal backs it up.
    if (speed < 0.1) break
    if (speed <= past) continue
    const rims = rig.vehicle.wheelStates.map((wheel) => Math.abs(wheel.angularVelocity) * radius)
    const locked = rims.map((rim) => rim < 0.1 * speed)
    fast++
    some += +locked.some(Boolean)
    // The kit's car faces −z, its front wheels placed first (`MACHINES`).
    front += +(locked[0] && locked[1])
    if (centred && locked[0] && locked[1]) steering = { ...input, steer: 0 }
    if (s < 12) continue
    const slips = rig.vehicle.wheelStates.map((wheel) => wheel.longitudinalSlip)
    ahead.push(slips[0], slips[1])
    behind.push(slips[2], slips[3])
    gears.push(rig.vehicle.gear)
  }
  return { covered, turned: Math.abs(turned), some, front, fast, ahead, behind, gears }
}

// From each speed, steering held: the least yaw its stop turns, degrees, and the least steps it
// brakes past a walk.
for (const [from, yaw, steps] of [
  [FROM, 15, 30],
  [SLOW, 10, 15],
] as const)
  test(`braked flat out from ${from} m/s, steering held, the car turns as it stops, no wheel locked down to a walk`, async () => {
    // A road car's anti-lock holds each tyre near its peak grip under full braking: it keeps
    // steering, down to a walking pace. Below 7 m/s a brake at its tyre's grip locked its wheel
    // within a step, the module braking a wheel before its tyre grips, whatever that tyre gives
    // back: handed whole there, the car slid on its locked tyres below 7 m/s, steering nothing.
    // Without it, its brakes lock a wheel (the next test).
    const { turned, some, fast } = await stop({}, { steer: 1 }, from)
    assert.ok(fast > steps, `braked past ${WALK} m/s for ${fast} steps`)
    assert.equal(some, 0, `no wheel locked past ${WALK} m/s: ${some} of ${fast} steps`)
    assert.ok(turned > yaw * DEG2RAD, `it steers as it stops: ${turned / DEG2RAD}°`)
  })

test('without its anti-lock, brakes past its front tyres’ grip lock them; on locked tyres it steers nothing', async () => {
  // The kit's brakes (`brakeGrip` 1, a friction of 1 under each wheel's share of the weight at
  // rest) lock no front wheel: braking moves weight onto them, and their tyres' peak, 0.92 met on
  // stone, grips past them. Its driven rear wheels the clutch ties to the engine up to its
  // capacity (`vehicleSpec.ts` CLUTCH), the module never letting the engine fall below its idle:
  // they lock while the gearbox shifts, its clutch open, or under brakes past what the clutch
  // hands them through the gear, and sliding then against their slide they no longer hold the car
  // steered from a spin — once its forward speed falls past zero, the brake pedal backs it up
  // (`vehicles.cpp` applyInput): with the module's own viscous clutch, a wheel locked at 79 of 555
  // steps past 10 m/s. Three times as strong, they lock the front ones,
  // steered: each slides against its slide, whatever way its wheel points, so the wheel let go
  // back to the centre as they lock turns the car no less. Before the cure a locked tyre gripped
  // across as one rolling, and the car turned. The yaw the car turned on in its first eighth of a
  // second, steered as its brakes came on, goes on: sliding against its slide on all four, its
  // tyres at ±1.33 m along it and its yaw inertia that of its 1.8 × 4.4 m box, 1.88 m² by its mass,
  // a slide's friction slows its yaw rate as its speed, to the power 1.33² / 1.88 = 0.94, and turns
  // it on by that rate times its speed over 1.94 times its slowing — some 7 to 9° from the 5°/s and
  // 24 m/s it locked at, slowing at 8.4 m/s². Its yaw is that of the car steered to the lock, not of
  // its locked tyres steered.
  const locking = { ...LOCKING, brakeGrip: 3 }
  const locked = await stop(locking, { steer: 1 }, FROM, FAST)
  assert.ok(
    locked.front > 0.5 * locked.fast,
    `its front wheels locked: ${locked.front} of ${locked.fast} steps`,
  )
  const centred = await stop(locking, { steer: 1 }, FROM, FAST, true)
  assert.ok(
    Math.abs(locked.turned - centred.turned) < 0.5 * DEG2RAD,
    `it slides on, steering nothing: ${locked.turned / DEG2RAD}° steered, ${centred.turned / DEG2RAD}° let go`,
  )
  const eased = await stop({ brakeGrip: 3 }, { steer: 1 })
  assert.equal(eased.some, 0, `the anti-lock eases brakes of any strength, down to ${WALK} m/s`)
  assert.ok(eased.turned > 15 * DEG2RAD, `and steers: ${eased.turned / DEG2RAD}°`)
})

test('braked flat out in gear, every tyre is held near its peak’s slip, the driven ones too', async () => {
  // The default tyre grips its peak up to a slip of 0.06 and falls to 0.83 of it at 0.2: the
  // anti-lock holds 0.10 (`antiLock` 0.04 past the peak's end), where it grips 95 % of its peak, and
  // a tyre held short of its grip rolls with the ground, at no slip. Brakes three times the kit's,
  // so that the pedal never falls short of the anti-lock's torque. Past 10 m/s its automatic
  // gearbox is in gear, shifting down a gear at a time — it lets go in neutral only from first —,
  // its clutch tying the driven rear wheels to the engine but while it shifts: the module turns
  // them toward the engine's spin before any brake (`WheeledVehicleController::PostCollide`), and
  // the anti-lock read before that braked them as if free.
  const { ahead, behind, gears, some } = await stop({ brakeGrip: 3 }, {}, FROM, FAST)
  assert.equal(some, 0, 'no wheel locked')
  const geared = gears.filter((gear) => gear > 0).length
  assert.ok(geared > 0.9 * gears.length, `in gear: ${geared} of ${gears.length} steps`)
  // Short of 0.05, a tyre that grips short of what it takes; past 0.144, one under 90 % of its peak.
  for (const [pair, slips] of [
    ['front', ahead],
    ['rear', behind],
  ] as const) {
    const slip = mean(slips)
    assert.ok(slip > 0.05 && slip < 0.144, `its ${pair} tyres at a slip of ${slip} on average`)
  }
})

for (const from of [FROM, SLOW])
  test(`braked flat out in a straight line from ${from} m/s, the anti-lock stops the car in no more ground than locked tyres`, async () => {
    // A tyre held near its peak grips more than one sliding past it, at its curve's least.
    const [eased, locked] = [await stop({}, {}, from), await stop(LOCKING, {}, from)]
    assert.ok(locked.some > 0, 'without it a wheel locks')
    assert.ok(eased.covered <= locked.covered, `${eased.covered} m against ${locked.covered} m`)
  })

/** A rig on stone sloping down toward −z by `slope` radians, a car of `options` resting on it at
 *  the middle, facing down it. */
async function slopeRig(slope: number, options: Partial<VehicleOptions>) {
  const rig = await jointRig()
  const ground = new Mesh(box(400, 1, 400), new Material('meshStandard', { physics: 'stone' }))
  ground.position.set(0, -0.5, 0)
  ground.rotation.x = -slope
  ground.physics = 'static'
  rig.scene.add(ground)
  const car = placeVehicle(rig, 'car', options, [0, 0.3, 0])
  car.body.rotation.x = -slope
  rig.run(60)
  return { rig, ...car }
}

/** `rig`'s `car` driven with `input` for `seconds`. */
function drive(
  rig: Rig,
  car: ReturnType<typeof placeVehicle>,
  input: Partial<VehicleInput>,
  seconds: number,
) {
  car.vehicle.drive({ ...RELEASED, ...input })
  rig.run(Math.round(seconds * 60))
}

test('braked down a slope, the car stops, parks and stays where it stopped', async () => {
  // At a walking pace and below nothing is eased: the brakes hold it. A manual gearbox in
  // neutral, so that the brake pedal held at a standstill never backs it up.
  const { rig, ...car } = await slopeRig(15 * DEG2RAD, { gearbox: 'manual' })
  drive(rig, car, { throttle: 1, gear: 1 }, 2)
  assert.ok(car.vehicle.speed > 5, `rolls down: ${car.vehicle.speed} m/s`)
  drive(rig, car, { brake: 1, gear: 0 }, 4)
  assert.ok(Math.abs(car.vehicle.speed) < 0.05, `stopped: ${car.vehicle.speed} m/s`)
  const at = rig.at(car.body)
  drive(rig, car, { brake: 1, gear: 0 }, 2)
  const crept = Math.hypot(...rig.at(car.body).map((v, i) => v - at[i]))
  // Freed, it would roll 5 m in these 2 s (g sin 15°, 2.5 m/s²). The module's brakes hold a wheel
  // by a velocity constraint alone, which leaves the body some millimetres a second: before the
  // cure the pedal held kept it driven and awake, and it crept 1.2 cm. Stopped with the brake held
  // and no throttle, it parks (`vehicles.cpp` applyInput) and sleeps, as one parked released
  // does (`parkedVehicles.test.ts`).
  assert.ok(crept < 1e-3, `held where it stopped: crept ${crept} m`)
})

test('the handbrake still locks the rear wheels, the front ones eased', async () => {
  // The handbrake locks them on purpose, for a slide: the anti-lock leaves the wheels it holds,
  // their foot brake with it, and eases the front ones alone. The throttle let go, it opens the
  // automatic gearbox's clutch: held, the clutch tied the driven rear wheels to the engine, which
  // the module never lets fall below its idle, and they still turned at 24 rad/s.
  const rig = await vehicleRig('car')
  for (let s = 0; s < 20 * 60 && rig.vehicle.speed < 20; s++)
    rig.hold({ throttle: 1 }, PHYSICS_STEP)
  rig.hold({ brake: 1, handbrake: true }, 0.3)
  assert.ok(rig.vehicle.speed > FAST, `still sliding: ${rig.vehicle.speed} m/s`)
  const [left, right, rearLeft, rearRight] = rig.vehicle.wheelStates
  for (const rear of [rearLeft, rearRight])
    assert.ok(Math.abs(rear.angularVelocity) < 0.5, `locked: ${rear.angularVelocity} rad/s`)
  for (const front of [left, right]) {
    const rim = Math.abs(front.angularVelocity) * MACHINES.car.radius
    assert.ok(rim > 0.5 * rig.vehicle.speed, `the front ones roll: ${rim} m/s`)
  }
})
