// The tyre marks a vehicle's wheels leave are laid step by step: a tick that took two steps hands
// the page each step's records in order (`TickRecords.steps`), and the marks it lays are those of
// two ticks of one step each — a slide of a single step marks whatever the display's rate.
import test from 'node:test'
import assert from 'node:assert/strict'
import { HALF_PI, NO_INDEX } from '../../../../math/src/constants.ts'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import type { PhysicsHost } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import { DEFAULT_PHYSICS_BUDGET, PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { vehicle } from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import {
  VEHICLE_STATE_WORDS,
  WHEEL_POSE_WORDS,
  WHEEL_STATE_WORDS,
  WHEEL_TYRE_AT,
  WHEEL_TYRE_WORDS,
} from '../../../../sdk-core/src/physics/vehicle/vehicleLayout.ts'
import { box, cylinder } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { createMarksGate } from '../../modules/marks/world/engine.ts'
import { holdMarkStore } from '../../modules/marks/kit.fixture.ts'
import { createPhysicsBodies } from '../bodies/bodies.ts'
import { physicsLink } from '../physicsLink.ts'
import { createPhysicsPoses } from '../poses.ts'
import { createVehicleTick } from '../recordTick.ts'
import { createPhysicsVehicles } from './vehicles.ts'

/** A car made in a session's vehicles over a scene whose marks it lays: its body a dynamic box,
 *  four wheels 0.2 m wide; `record(x, slide)` its state's words at `x` along the road, each tyre
 *  on a ground no body names, sliding `slide` m/s. */
function carRig() {
  const scene = new Group()
  scene._link = physicsLink(null, { pose() {}, structure() {}, content() {} })
  const writer = new CommandWriter()
  const budget = { ...DEFAULT_PHYSICS_BUDGET, bodies: 8 }
  const state = createPhysicsPoses(budget.bodies, scene).state
  const bodies = createPhysicsBodies(writer, budget, {} as PhysicsHost, scene, state, {
    fixedStep: PHYSICS_STEP,
  })
  const vehicles = createPhysicsVehicles(writer, bodies, () => {})
  const body = new Mesh(box(2, 0.5, 4), new Material('meshStandard'))
  body.physics = 'dynamic'
  const wheels = [-1.25, 1.25].flatMap((z) =>
    [-0.8, 0.8].map((x) => {
      const wheel = new Mesh(cylinder(0.3, 0.3, 0.2), new Material('meshStandard'))
      wheel.position.set(x, -0.3, z)
      wheel.rotation.z = HALF_PI
      body.add(wheel)
      return wheel
    }),
  )
  scene.add(body)
  const car = vehicle.car(body, { wheels })
  const marks = createMarksGate()
  holdMarkStore(scene, marks)
  bodies.reconcile(new Set(), (error) => {
    throw error
  })
  vehicles.reconcile(new Set([car]))
  assert.ok(car._id >= 0, 'the car made')
  const record = (x: number, slide: number) => {
    const words = new Uint32Array(VEHICLE_STATE_WORDS + 4 * WHEEL_STATE_WORDS),
      floats = new Float32Array(words.buffer)
    words[0] = car._id
    words[1] = 4
    for (let w = 0; w < 4; w++) {
      const t = VEHICLE_STATE_WORDS + 4 * WHEEL_POSE_WORDS + w * WHEEL_TYRE_WORDS
      floats[t + WHEEL_TYRE_AT.onGround] = 1
      floats[t + WHEEL_TYRE_AT.contactPoint] = x + (w < 2 ? -1.25 : 1.25)
      floats[t + WHEEL_TYRE_AT.contactPoint + 2] = w % 2 ? 0.8 : -0.8
      words[t + WHEEL_TYRE_AT.contactBody] = NO_INDEX
      floats[t + WHEEL_TYRE_AT.normalY] = 1
      floats[t + WHEEL_TYRE_AT.load] = 4000
      floats[t + WHEEL_TYRE_AT.slideAlong] = slide
      floats[t + WHEEL_TYRE_AT.groundMaterial] = -1
    }
    return words
  }
  /** One tick of the worker that took `steps` steps, each a record, as the page hears it. */
  const tick = (steps: readonly Uint32Array[]) => {
    const records = createVehicleTick()
    for (const step of steps) records.gather(step, true)
    const { steps: each } = records.take()!
    vehicles.lay(each!, new Float32Array(each!.buffer), each!.length)
  }
  return { marks, record, tick }
}

test('a drive laid two steps a tick lays the nodes it lays one step a tick, each step’s slide among them', () => {
  // Twelve steps 0.15 m apart, the tyres sliding every other one: the even steps.
  const drive = (rig: ReturnType<typeof carRig>) =>
    Array.from({ length: 12 }, (_, k) => rig.record(k * 0.15, k % 2 ? 0 : 8))
  const one = carRig(),
    two = carRig()
  for (const step of drive(one)) one.tick([step])
  const steps = drive(two)
  for (let k = 0; k < steps.length; k += 2) two.tick([steps[k], steps[k + 1]])
  assert.ok(one.marks.count > 0, `${one.marks.count} nodes laid one step a tick`)
  assert.equal(two.marks.count, one.marks.count, 'as many two steps a tick')
  const words = one.marks.count * 12
  assert.deepEqual(
    [...two.marks.nodes!.subarray(0, words)],
    [...one.marks.nodes!.subarray(0, words)],
    'the same nodes',
  )
})
