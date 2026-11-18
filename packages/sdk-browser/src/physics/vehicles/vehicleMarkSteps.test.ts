// The tyre marks a vehicle's wheels leave are laid step by step: a tick that took two steps hands
// the page each step's records in order (`TickRecords.steps`), and the marks it lays are those of
// two ticks of one step each — a slide of a single step marks whatever the display's rate.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import { BODY_INDEX } from '../../../../sdk-core/src/physics/layout.ts'
import type { PhysicsHost } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import { DEFAULT_PHYSICS_BUDGET, PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { vehicle } from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import { FOUR, rig } from '../../../../sdk-core/src/physics/vehicle/vehicle.fixture.ts'
import {
  VEHICLE_STATE_WORDS,
  WHEEL_POSE_WORDS,
  WHEEL_STATE_WORDS,
  WHEEL_TYRE_AT,
  WHEEL_TYRE_WORDS,
} from '../../../../sdk-core/src/physics/vehicle/vehicleLayout.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import {
  MARK_NODE,
  MARK_NODE_WORDS,
} from '../../../../sdk-core/src/modules/marks/ring/markLayout.ts'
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
  const { body, wheels } = rig(FOUR)
  body.physics = 'dynamic'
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
      // The car rolls along x: each wheel's own z ahead of it, its x across the road.
      const [across, ahead] = FOUR[w]
      floats[t + WHEEL_TYRE_AT.contactPoint] = x + ahead
      floats[t + WHEEL_TYRE_AT.contactPoint + 2] = across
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
  return { marks, record, tick, car, vehicles, wheels, body, bodies }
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

test('a vehicle not made again at a set (a wheel destroyed since) lets its tracks go', () => {
  const rig = carRig()
  for (let k = 0; k < 4; k++) rig.tick([rig.record(k * 0.15, 8)])
  assert.equal(rig.marks.tracks.length, 1, 'its tracks laid')
  // A wheel's size set, then the wheel destroyed before the tick sends it: made again, it is not.
  rig.car.set({ wheelWidth: 0.3 })
  rig.wheels[0].destroy()
  rig.vehicles.flush()
  assert.equal(rig.car._host, null, 'not made again')
  assert.equal(rig.marks.tracks.length, 0, 'no track left to draw a head from, nor holding it')
})

test('a vehicle made again on its rebuilt body keeps its tracks running', () => {
  const rig = carRig()
  for (let k = 0; k < 4; k++) rig.tick([rig.record(k * 0.15, 8)])
  const [tracks] = rig.marks.tracks
  // Its body's shape changed while it drives: the body rebuilt, the vehicle made again on it.
  rig.bodies.reconcile(new Set([rig.body]), (error) => {
    throw error
  })
  rig.vehicles.reconcile(new Set([rig.car]))
  assert.ok(rig.car._host, 'made again')
  assert.deepEqual(rig.marks.tracks, [tracks], 'the same tracks, not let go')
})

test('a vehicle made again in a slide round a curve lays the strip it lays made once: the steps it took before, still on their way, mark under its old id', () => {
  // The car drives round a circle of 8 m, 0.15 m a step, its tyres sliding all the way.
  const radius = 8,
    step = 0.15
  const curve = (rig: ReturnType<typeof carRig>, k: number) => {
    const words = rig.record(0, 8),
      floats = new Float32Array(words.buffer),
      heading = (k * step) / radius,
      [cos, sin] = [Math.cos(heading), Math.sin(heading)]
    for (let w = 0; w < 4; w++) {
      const t = VEHICLE_STATE_WORDS + 4 * WHEEL_POSE_WORDS + w * WHEEL_TYRE_WORDS,
        [across, ahead] = FOUR[w]
      floats[t + WHEEL_TYRE_AT.contactPoint] = radius * sin + ahead * cos - across * sin
      floats[t + WHEEL_TYRE_AT.contactPoint + 2] = radius * (1 - cos) + ahead * sin + across * cos
    }
    return words
  }
  const once = carRig(),
    again = carRig()
  for (let k = 0; k < 24; k++) once.tick([curve(once, k)])
  for (let k = 0; k < 10; k++) again.tick([curve(again, k)])
  // Four steps the worker took before it hears of the making: their records come after it.
  const onTheirWay = [10, 11, 12, 13].map((k) => curve(again, k)),
    before = again.car._id
  again.bodies.reconcile(new Set([again.body]), (error) => {
    throw error
  })
  again.vehicles.reconcile(new Set([again.car]))
  assert.notEqual(again.car._id, before, 'made again under another id')
  for (const words of onTheirWay) again.tick([words])
  for (let k = 14; k < 24; k++) again.tick([curve(again, k)])
  assert.ok(once.marks.count > 0, `${once.marks.count} nodes laid`)
  assert.equal(again.marks.count, once.marks.count, 'as many nodes')
  const nodes = again.marks.nodes!
  assert.deepEqual(
    [...nodes.subarray(0, again.marks.count * MARK_NODE_WORDS)],
    [...once.marks.nodes!.subarray(0, once.marks.count * MARK_NODE_WORDS)],
    'the same nodes',
  )
  // No segment cuts the curve across the making: none longer than three of a wheel's steps.
  for (let n = 0; n < again.marks.count; n++) {
    const at = n * MARK_NODE_WORDS,
      previous = nodes[at + MARK_NODE.previous]
    if (previous < 0) continue
    const from = previous * MARK_NODE_WORDS,
      length = Math.hypot(
        nodes[at + MARK_NODE.x] - nodes[from + MARK_NODE.x],
        nodes[at + MARK_NODE.y] - nodes[from + MARK_NODE.y],
        nodes[at + MARK_NODE.z] - nodes[from + MARK_NODE.z],
      )
    assert.ok(length < 3 * step, `node ${n}: a segment of ${length.toFixed(3)} m`)
  }
})

test('a vehicle taken out lays nothing from its records still on their way, nor does the one that takes its slot', () => {
  const rig = carRig()
  for (let k = 0; k < 4; k++) rig.tick([rig.record(k * 0.15, 8)])
  const onTheirWay = [4, 5].map((k) => rig.record(k * 0.15, 8)),
    before = rig.car._id
  rig.vehicles.reconcile(new Set())
  const laid = rig.marks.count
  rig.tick([onTheirWay[0]])
  assert.equal(rig.marks.count, laid, 'taken out: nothing laid')
  // Another car on the same body takes the slot the first left.
  const next = vehicle.car(rig.body, { wheels: rig.wheels })
  rig.vehicles.reconcile(new Set([next]))
  assert.equal(next._id & BODY_INDEX, before & BODY_INDEX, 'the same slot')
  rig.tick([onTheirWay[1]])
  assert.equal(rig.marks.count, laid, 'the first car’s steps are not the next one’s')
  assert.equal(rig.marks.tracks.length, 0, 'no tracks made for it')
})
