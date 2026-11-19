// Where a cylinder wheel stands on the ground, on the committed module (`terrainWheels.cpp`
// `standing`): on its tread's flat, under its centre — the mid-plane of a wheel square to flat
// ground, a left one's and a right one's alike —, and leant past the flat, at the flat's low edge
// where the rounded shoulder begins. The cast meets the flat along a line across it; taken at
// the end of it the cylinder's support ties to its axle, the contact stood on the same side of
// the world for a left wheel as for a right one, swapped ends with a breath of roll, and the two
// tyres of an axle bore kilonewtons apart from one step to the next.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Vehicle } from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Rig } from '../joints/joints.fixture.ts'
import {
  flatRig,
  MACHINES,
  placeMachine,
  placeVehicle,
  RELEASED,
  type Machine,
} from './vehicles.fixture.ts'

/** A 4×2 truck of 18 t on 0.52 m tyres, 0.32 m singles in front and 0.62 m twins at the rear,
 *  its wheelbase 4.8 m (`vehicleAxles.test.ts`). */
const TRUCK: Machine = {
  size: [2.5, 1.2, 7],
  mass: 18000,
  wheels: (
    [
      [-2.4, 0.32],
      [2.4, 0.62],
    ] as const
  ).flatMap(([z, width]) => [-1, 1].map((x) => [x, -0.9, z, 0.52, width] as const)),
}

/** Where `point`, in the world, lies in `body`'s frame after the last step. */
const inBody = (rig: Rig, body: Mesh, point: Vector3) =>
  point
    .clone()
    .sub(new Vector3(...rig.at(body)))
    .applyQuaternion(new Quaternion(...rig.turn(body)).invert())

/**
 * `steps` steps of `rig`, at each of which every wheel of `placed`, placed at `xs` across its body,
 * touches the ground on its mid-plane — its contact's `x` in the body's frame its own `x` to a
 * millimetre —, and the two tyres of each axle bear alike to 1 %.
 */
function standAlike(
  rig: Rig,
  { body, vehicle }: { body: Mesh; vehicle: Vehicle },
  xs: readonly number[],
  steps: number,
  what: string,
) {
  let off = 0,
    apart = 0
  for (let s = 0; s < steps; s++) {
    rig.run(1)
    const wheels = vehicle.wheelStates
    wheels.forEach((wheel, i) => {
      assert.ok(wheel.onGround, `${what}: wheel ${i} off the ground at step ${s}`)
      off = Math.max(off, Math.abs(inBody(rig, body, wheel.contactPoint).x - xs[i]))
    })
    for (let i = 0; i < wheels.length; i += 2) {
      const [left, right] = [wheels[i].load, wheels[i + 1].load]
      apart = Math.max(apart, Math.abs(left - right) / ((left + right) / 2))
    }
  }
  assert.ok(off < 1e-3, `${what}: a contact ${off} m off its wheel's mid-plane`)
  assert.ok(apart < 0.01, `${what}: an axle's two tyres bear ${apart} of their load apart`)
}

test('a car and a truck stand on their tyres’ mid-planes, stopped and rolling straight, each axle’s two tyres bearing alike', async () => {
  const machines = [
    {
      what: 'the car',
      place: (rig: Rig) => placeVehicle(rig, 'car'),
      xs: MACHINES.car.wheels.map(([x]) => x),
    },
    {
      // Cast one step in four, its wheels told where they stand in between.
      what: 'the car cast every fourth step',
      place: (rig: Rig) => placeVehicle(rig, 'car', { wheelTestInterval: 4 }),
      xs: MACHINES.car.wheels.map(([x]) => x),
    },
    {
      what: 'the truck',
      place: (rig: Rig) => placeMachine(rig, TRUCK),
      xs: TRUCK.wheels.map(([x]) => x),
    },
  ]
  for (const { what, place, xs } of machines) {
    const rig = await flatRig()
    const placed = place(rig)
    rig.run(30)
    // Stopped, it parks; asleep, its wheels are told where they stand between two casts
    // (`PredictContactProperties`).
    standAlike(rig, placed, xs, 120, `${what} stopped`)
    placed.vehicle.drive({ ...RELEASED, throttle: 0.5 })
    standAlike(rig, placed, xs, 180, `${what} rolling`)
    const { speed } = placed.vehicle
    assert.ok(speed > 2, `${what} rolls at ${speed} m/s`)
  }
})

test('a car cast one step in four stands on its four tyres from its first step, at its rest', async () => {
  // A wheel on no ground has no contact to foresee: each was cast only at its own turn among the
  // four, the car stood on one tyre at its first step and on four at its fourth, sank 15 mm and
  // rolled 5.7 mrad. Its rest: its weight shared alike, the car's 1,470 kg on four springs.
  const rig = await flatRig()
  const { vehicle } = placeVehicle(rig, 'car', { wheelTestInterval: 4 })
  rig.run(1)
  const share = (MACHINES.car.mass * 9.81) / 4
  vehicle.wheelStates.forEach((wheel, i) => {
    assert.ok(wheel.onGround, `wheel ${i} off the ground at the first step`)
    assert.ok(
      Math.abs(wheel.load / share - 1) < 0.01,
      `wheel ${i} bears ${wheel.load} N of ${share}`,
    )
  })
})

test('a car whose wheels are never cast finds no ground under them as it falls onto it', async () => {
  // A `wheelTestInterval` of 0 never casts: dropped from a metre above its rest, its wheels on no
  // ground were cast at each step all the same, and found the ground as it came near. 40 steps
  // see it fall the metre, 27 of them, and land, short of its sleep.
  const rig = await flatRig()
  const { vehicle } = placeVehicle(rig, 'car', { wheelTestInterval: 0 }, [0, 1, 0])
  for (let s = 0; s < 40; s++) {
    rig.run(1)
    vehicle.wheelStates.forEach((wheel, i) =>
      assert.ok(!wheel.onGround, `wheel ${i} cast onto the ground at step ${s}`),
    )
  }
})

test('a wheel leant stands under its centre while its flat reaches there, then on the flat’s low edge, without a jump', async () => {
  // The car's front wheels leant out at the top by their camber, a hundredth of a radian at a
  // time to 0.6, the car held awake by its handbrake so that its wheels are cast at each step.
  const rig = await flatRig()
  const car = placeVehicle(rig, 'car')
  car.vehicle.drive({ ...RELEASED, handbrake: true })
  rig.run(30)
  // Its cylinder rounded by `wheelCastRounding`'s 0.1 of its half width: a flat 0.1125 m each
  // side of its mid-plane, swept by the rounding from an inner radius of 0.3175 m.
  const { radius, width, wheels } = MACHINES.car
  const rounding = 0.1 * Math.min(width / 2, radius)
  const [flat, inner, hub] = [width / 2 - rounding, radius - rounding, wheels[1][0]]
  let last = hub,
    worst = 0,
    jump = 0,
    mirror = 0
  for (let k = 0; k <= 60; k++) {
    const camber = k / 100
    car.vehicle.set({ camber })
    rig.run(10)
    const [left, right] = [0, 1].map(
      (i) => inBody(rig, car.body, car.vehicle.wheelStates[i].contactPoint).x,
    )
    // The right one's mid-plane meets the ground `inner sin camber` inside its hub, and its
    // flat's outer edge, the low one, `flat cos camber` out from there: past the hub while
    // `inner tan camber` is short of the flat, inside it beyond.
    const bottom = hub - inner * Math.sin(camber)
    const edge = bottom + flat * Math.cos(camber)
    worst = Math.max(worst, Math.abs(right - Math.min(hub, edge)))
    if (k > 0) assert.ok(right > bottom, `at a camber of ${camber}: ${right} on its high side`)
    jump = Math.max(jump, Math.abs(right - last))
    mirror = Math.max(mirror, Math.abs(left + right))
    last = right
  }
  assert.ok(worst < 2e-3, `a contact ${worst} m off its hub's foot or its flat's low edge`)
  // Each hundredth of a radian moves it by `inner` of it at most; a jump across the flat, 0.11 m.
  assert.ok(jump < 0.01, `it jumps ${jump} m from one camber to the next`)
  assert.ok(mirror < 2e-3, `the left wheel stands ${mirror} m from the right's mirror`)
})
