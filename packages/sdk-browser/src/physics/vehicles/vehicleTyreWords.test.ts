// What each tyre tells of its ground after a step, on the committed module (`vehicleLayout.ts`
// WHEEL_TYRE_AT from `normalX`, `vehicles.cpp` putGround), what a tyre mark is drawn from: the
// ground's normal, the tyre's load, its tread's slides along and across, and the terrain material
// under it. A car spinning its driven wheels slides them along, one shoved sideways slides across,
// one rolling slides nowhere; at rest each tyre carries a quarter of its weight on flat ground, and
// asleep its last state slides nowhere; on a painted height field each tyre names its material.
// Needs the module built with the vehicle sources (layout 35).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { fieldOf } from '../heightField.fixture.ts'
import { jointRig } from '../joints/joints.fixture.ts'
import {
  driveCar,
  MACHINES,
  placeVehicle,
  UNLIMITED,
  vehicleRig,
  type VehicleRig,
} from './vehicles.fixture.ts'

const { mass, radius } = MACHINES.car
/** A quarter of the car's weight, N. */
const QUARTER = (mass * 9.81) / 4

/** The car's tyres after the last step: its front pair, then its rear pair. */
const pairs = (rig: VehicleRig) => {
  const [left, right, rearLeft, rearRight] = rig.vehicle.wheelStates
  return { front: [left, right], rear: [rearLeft, rearRight] }
}

test('at full throttle free of its grip, the driven tyres slide along, their rims past the ground', async () => {
  // The rear tyres spin past the ground under them (`UNLIMITED`): a burnout's mark. The front
  // ones, driven by nothing, roll on.
  const rear: number[] = [],
    front: number[] = [],
    gaps: number[] = []
  await driveCar(UNLIMITED, { throttle: 1 }, 1, (rig) => {
    const tyres = pairs(rig)
    for (const tyre of tyres.rear) {
      rear.push(tyre.slideAlong)
      // Its rim's speed less the car's, the way it rolls.
      gaps.push(Math.abs(tyre.slideAlong - (tyre.angularVelocity * radius - rig.vehicle.speed)))
    }
    for (const tyre of tyres.front) front.push(Math.abs(tyre.slideAlong))
  })
  assert.ok(maxOf(rear) > 1, `the driven tyres spin past the ground: ${maxOf(rear)} m/s`)
  assert.ok(maxOf(gaps) < 0.3, `by their rims' speed over the car's: ${maxOf(gaps)} m/s off`)
  assert.ok(maxOf(front) < 0.5, `the front ones roll: ${maxOf(front)} m/s`)
})

test('shoved sideways, every tyre slides across, to its right', async () => {
  const rig = await vehicleRig('car')
  // 6 m/s to the car's right (+x, it faces −z): its tyres, braked as it stands, slide across.
  rig.writer.impulse(rig.body.physics!._index, [6 * mass, 0, 0])
  rig.hold({}, PHYSICS_STEP)
  for (const tyre of rig.vehicle.wheelStates) {
    assert.ok(tyre.onGround, 'on the ground')
    assert.ok(tyre.slideAcross > 1, `slides across: ${tyre.slideAcross} m/s`)
    assert.ok(Math.abs(tyre.slideAlong) < 0.5, `not along: ${tyre.slideAlong} m/s`)
  }
})

test('rolling steady, no tyre slides', async () => {
  const rig = await vehicleRig('car')
  for (let s = 0; s < 10 * 60 && rig.vehicle.speed < 15; s++)
    rig.hold({ throttle: 1 }, PHYSICS_STEP)
  rig.hold({}, 0.5)
  assert.ok(rig.vehicle.speed > 10, `rolling: ${rig.vehicle.speed} m/s`)
  for (const tyre of rig.vehicle.wheelStates) {
    assert.ok(Math.abs(tyre.slideAlong) < 0.3, `along: ${tyre.slideAlong} m/s`)
    assert.ok(Math.abs(tyre.slideAcross) < 0.1, `across: ${tyre.slideAcross} m/s`)
  }
})

test('at rest on flat stone each tyre carries a quarter of the weight, the ground up, no terrain under it; asleep, its last state slides nowhere', async () => {
  const rig = await vehicleRig('car')
  // Its handbrake pulled, it stays awake: its state is written every step.
  rig.hold({ handbrake: true }, 0.2)
  for (const tyre of rig.vehicle.wheelStates) {
    assert.ok(Math.abs(tyre.load - QUARTER) < 0.15 * QUARTER, `${tyre.load} N of ${QUARTER}`)
    assert.ok(tyre.contactNormal.y > 0.999, `the ground's up: ${tyre.contactNormal.toArray()}`)
    assert.ok(Math.abs(tyre.slideAlong) < 0.05 && Math.abs(tyre.slideAcross) < 0.05, 'still')
    assert.equal(tyre.groundMaterial, -1, 'a box, no height field')
  }
  // Released, it parks and sleeps: written as it falls asleep, then never until it moves.
  rig.hold({}, 10)
  for (const tyre of rig.vehicle.wheelStates)
    assert.deepEqual([tyre.slideAlong, tyre.slideAcross], [0, 0], 'asleep, no slide')
})

test('on a height field of three materials, each tyre names the rank of the one under it', async () => {
  // Three bands of 32 m across x, ranks 2, 1 and 0 from −x; a car resting on each.
  const rig = await jointRig()
  const ground = new Mesh(undefined, new Material('meshStandard', { physics: 'stone' }))
  ground.position.set(-48, 0, -48)
  const field = fieldOf(
    97,
    () => 0,
    (i) => (i < 32 ? 2 : i < 64 ? 1 : 0),
  )
  const materials = [{}, { friction: 0.5 }, { friction: 0.9 }]
  ground.physics = { type: 'static', shape: { ...field, materials } }
  rig.scene.add(ground)
  const cars = [-32, 0, 32].map((x) => placeVehicle(rig, 'car', {}, [x, 0, 0]).vehicle)
  rig.run(90)
  cars.forEach((car, k) => {
    for (const tyre of car.wheelStates) {
      assert.ok(tyre.onGround, `car ${k}: on the field`)
      assert.equal(tyre.groundMaterial, 2 - k, `car ${k}: on its band's material`)
    }
  })
})
