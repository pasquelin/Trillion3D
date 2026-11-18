// A module made in another's place takes on its state (`jolt_carry_save`, `jolt_carry_load`): the
// same scene made in a fresh module, the old one's state read in after the commands that make it
// and before its first step, steps on as the module never replaced does, step for step — a car
// driven hard keeps its speed, engine, gear and wheels turning, its rear wheels' spin past their
// rolling too (no slip at the first step), the slip its tyres last met and the load each told at
// the last step, written again by the fresh module's first run of no step, a cloth mid-swing its
// vertices where they were and as they moved, a car on a painted height field's ice its drive,
// the part of its ground each wheel touches carried, a falling ragdoll its parts' velocities.
// What it does not carry — the contacts' and joints' last impulses — leaves a gap within the
// tolerances. Run on the committed module: red until it is built with `carry.cpp`, the car on
// the ice until `vehicles.cpp` carries its wheels' ground parts and its tyres' slips.
import test from 'node:test'
import assert from 'node:assert/strict'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { ASLEEP_BIT, BODY_INDEX, POSE_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import {
  PART_POSE_WORDS,
  RAGDOLL_STATE_WORDS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { SOFT_STATE_WORDS } from '../../../../sdk-core/src/physics/soft/softLayout.ts'
import type { SoftBodyOptions } from '../../../../sdk-core/src/physics/soft/soft.ts'
import {
  VEHICLE_STATE_WORDS,
  WHEEL_POSE_WORDS,
  WHEEL_TYRE_AT,
  WHEEL_TYRE_WORDS,
} from '../../../../sdk-core/src/physics/vehicle/vehicleLayout.ts'
import { plane } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { fieldOf } from '../heightField.fixture.ts'
import { gap, jointRig } from '../joints/joints.fixture.ts'
import { ragdollWorld } from '../ragdoll/ragdoll.fixture.ts'
import { engineIdOf } from '../simulatedIds.ts'
import { flatRig, placeVehicle, RELEASED } from '../vehicles/vehicles.fixture.ts'
import type { ToPhysics } from '../protocol.ts'
import { carryIn, carryOut } from './sessionCarry.ts'
import type { SessionParts } from './sessionParts.ts'

const HARD = { throttle: 1, brake: 0, steer: 0.6, handbrake: false }
/** The car's rear left wheel: never steered, its turn its spin alone. */
const REAR = 2

/** A car on flat stone and a cloth hung by two corners, their commands written, none run. */
async function scene() {
  const rig = await flatRig()
  const { body, vehicle, machine } = placeVehicle(rig, 'car')
  const cloth = new Mesh(plane(1, 1, 6, 6), new Material('meshStandard'))
  cloth.position.set(-6, 3, 0)
  cloth.physics = { type: 'cloth', pins: [0, 6] } as SoftBodyOptions
  rig.scene.add(cloth)
  rig.run(0)
  const bodies = Uint32Array.from([body, cloth], (mesh) => engineIdOf(rig.bodies, mesh))
  return { rig, body, vehicle, radius: machine.radius, bodies }
}

/** A car facing −z on the ice of a height field 96 m a side of two materials, near the field's
 *  +z edge, its commands written, none run: the field's road of its own friction, ice of rank 1
 *  below x −32, the car at x −40. With the hole's, Jolt holds three, a quad's rank in two bits,
 *  one of the four naming none. */
async function paintedScene() {
  const rig = await jointRig()
  const ground = new Mesh(undefined, new Material('meshStandard', { physics: 'stone' }))
  ground.position.set(-48, 0, -48)
  const field = fieldOf(
    97,
    () => 0,
    (i) => (i < 16 ? 1 : 0),
  )
  ground.physics = { type: 'static', shape: { ...field, materials: [{}, { friction: 0.02 }] } }
  rig.scene.add(ground)
  const { body, vehicle } = placeVehicle(rig, 'car', {}, [-40, 0, 40])
  rig.run(0)
  return { rig, body, vehicle, bodies: Uint32Array.of(engineIdOf(rig.bodies, body)) }
}

/** Each wheel's turn in the body's frame after the last step. */
function wheelTurns(rig: Awaited<ReturnType<typeof scene>>['rig']) {
  const words = rig.jolt.vehicles()
  const floats = new Float32Array(words.buffer, words.byteOffset, words.length)
  return Array.from({ length: words[1] }, (_, i) => {
    const at = VEHICLE_STATE_WORDS + i * WHEEL_POSE_WORDS + 3
    return Array.from(floats.subarray(at, at + 4))
  })
}

/** Each tyre's load after the last step, N (`WHEEL_TYRE_AT` load). */
function tyreLoads(rig: Awaited<ReturnType<typeof scene>>['rig']) {
  const words = rig.jolt.vehicles()
  const floats = new Float32Array(words.buffer, words.byteOffset, words.length)
  const count = words[1]
  const first = VEHICLE_STATE_WORDS + count * WHEEL_POSE_WORDS + WHEEL_TYRE_AT.load
  return Array.from({ length: count }, (_, i) => floats[first + i * WHEEL_TYRE_WORDS])
}

type Carried = Pick<Awaited<ReturnType<typeof paintedScene>>, 'rig' | 'body' | 'vehicle'>

/** The carried car `b` where the car never carried `a` is at `step`, as fast, as revved, in its
 *  gear. */
function drivesAlike(b: Carried, a: Carried, step: string) {
  assert.ok(gap(b.rig.at(b.body), a.rig.at(a.body)) < 1e-3, step)
  assert.ok(Math.abs(b.vehicle.speed - a.vehicle.speed) < 0.02, `${step}: speed`)
  assert.ok(Math.abs(b.vehicle.rpm - a.vehicle.rpm) < 20, `${step}: rpm`)
  assert.equal(b.vehicle.gear, a.vehicle.gear, `${step}: gear`)
}

/** The angle between two turns, radians. */
const between = (p: number[], q: number[]) =>
  2 * Math.acos(Math.min(1, Math.abs(p[0] * q[0] + p[1] * q[1] + p[2] * q[2] + p[3] * q[3])))

/** The soft words' floats, past their record's head. */
const vertices = (words: ArrayLike<number>) =>
  new Float32Array(Uint32Array.from(words).buffer).subarray(SOFT_STATE_WORDS)

test('a car driven hard and a cloth mid-swing, carried into a fresh module, step on as in the module never replaced', async () => {
  const a = await scene()
  a.rig.jolt.step(a.rig.writer.take(), 0)
  a.vehicle.drive(HARD)
  a.rig.run(120)
  const soft = Array.from(a.rig.jolt.soft())
  let turns = wheelTurns(a.rig)
  const loads = tyreLoads(a.rig)
  const words = a.rig.jolt.carryOut(a.bodies, Uint32Array.of(a.vehicle._id))
  // Driven hard: its engine revved, its rear wheel turning past 0.1 rad a step (`spun` below)
  // from 2 m/s, its launch pushed at its traction limit, its clutch slipping to hand the rear
  // tyres what they take (`vehicleHandling.test.ts`).
  assert.ok(a.vehicle.speed > 4 && a.vehicle.rpm > 1000, `driven: ${a.vehicle.speed} m/s`)
  assert.ok(soft.length > SOFT_STATE_WORDS, 'the cloth still swings')
  const b = await scene()
  b.vehicle.drive(HARD)
  b.rig.jolt.carryIn(words, b.bodies, Uint32Array.of(b.vehicle._id))
  b.rig.jolt.step(b.rig.writer.take(), 0)
  assert.deepEqual(Array.from(b.rig.jolt.soft()), soft, 'every vertex where it swung to')
  // Its springs' last impulses over the last step's length, which the carry hands on: read over
  // none, the fresh module wrote no load, and a tyre mark lost a segment at the carry.
  assert.ok(
    loads.every((load) => load > 0),
    `loaded: ${loads}`,
  )
  assert.deepEqual(tyreLoads(b.rig), loads, 'each tyre loaded as it was')
  for (let s = 1; s <= 5; s++) {
    a.rig.run(1)
    b.rig.run(1)
    const [now, then] = [wheelTurns(b.rig), wheelTurns(a.rig)]
    if (s === 1) {
      // Spinning as it spun: the rear wheel's spin over the step against the body's speed. At full
      // throttle it spins past its rolling, as far as its throttle held to its tyres' grip lets it
      // (`tractionLimit`, which reads the weight the last step left on them, in Jolt's own state,
      // and its rim against the ground under it, the way it rolls along that ground in the
      // carry's: one spinning past twice its peak's slip is handed less): a spin the body's speed
      // does not give back, the carry alone hands it on. Read as a turn under a quarter of one,
      // which the angle between two turns never folds.
      const spun = between(turns[REAR], then[REAR])
      assert.ok(spun > 0.1 && spun < Math.PI / 2, `the module never replaced spins: ${spun} rad`)
      const slip = (turn: number[], speed: number) =>
        ((between(turns[REAR], turn) / PHYSICS_STEP) * a.radius - speed) / speed
      const kept = slip(then[REAR], a.vehicle.speed)
      assert.ok(Math.abs(slip(now[REAR], b.vehicle.speed) - kept) < 0.02, 'no slip at the carry')
    }
    const step = `step ${s}`
    drivesAlike(b, a, step)
    now.forEach((turn, i) => assert.ok(between(turn, then[i]) < 0.01, `${step}: wheel ${i}`))
    const [cloth, kept] = [Array.from(b.rig.jolt.soft()), Array.from(a.rig.jolt.soft())]
    assert.deepEqual(cloth.slice(0, SOFT_STATE_WORDS), kept.slice(0, SOFT_STATE_WORDS))
    const [moved, swung] = [vertices(cloth), vertices(kept)]
    swung.forEach((value, i) => assert.ok(Math.abs(moved[i] - value) < 1e-3, `${step}: ${i}`))
    turns = then
  }
})

test('a car carried into a fresh module on a painted height field drives on as in the module never replaced', async () => {
  const full = { ...RELEASED, throttle: 1 }
  const a = await paintedScene()
  a.rig.jolt.step(a.rig.writer.take(), 0)
  a.vehicle.drive(full)
  // On the ice its rear tyres push it at a fraction of what they would on the road: it gathers
  // speed slowly, its engine near its idle.
  a.rig.run(240)
  const words = a.rig.jolt.carryOut(a.bodies, Uint32Array.of(a.vehicle._id))
  assert.ok(a.vehicle.speed > 1, `driven: ${a.vehicle.speed} m/s`)
  const b = await paintedScene()
  b.vehicle.drive(full)
  b.rig.jolt.carryIn(words, b.bodies, Uint32Array.of(b.vehicle._id))
  b.rig.jolt.step(b.rig.writer.take(), 0)
  // The fresh module's first step holds its throttle to its tyres' grip on their ground before
  // Jolt casts its wheels again: their ground's body in Jolt's own state, its part — the ice's
  // quad — and their slips in the carry's (`saveVehicle`). An empty part reads the field's own
  // friction (`terrain.cpp`), the road's: the throttle would hand the tyres some six times what
  // they grip on the ice, and they would spin where those of the module never replaced grip.
  for (let s = 1; s <= 5; s++) {
    a.rig.run(1)
    b.rig.run(1)
    drivesAlike(b, a, `step ${s}`)
  }
})

/** Each part's place after the last step of `world`'s one ragdoll. */
function partsOf(world: Awaited<ReturnType<typeof ragdollWorld>>) {
  const words = world.jolt.ragdolls()
  const floats = new Float32Array(words.buffer, words.byteOffset, words.length)
  return Array.from({ length: words[1] }, (_, k) => {
    const at = RAGDOLL_STATE_WORDS + k * PART_POSE_WORDS
    return Array.from(floats.subarray(at, at + 3))
  })
}

/** A world of one humanoid let fall limp from 2 m up, made by its first frame: its fall's reflexes
 *  off, their state being the module's own, which no carry hands on (docs/PHYSICS.md, "Not
 *  carried") — a fresh module begins them anew, its arms a few cm/s off the ended one's. */
async function falling() {
  const world = await ragdollWorld()
  const { model, ragdoll } = world.place()
  model.position.y = 2
  ragdoll.fall()
  ragdoll.reflexes = { brace: 0, protectHead: 0, windmill: 0 }
  world.frame()
  return world
}

/** What a session's carry reads of `world`, its worker's messages kept in `posted`: ready, its
 *  worker too, with no carry of its own. */
const sessionOf = (world: Awaited<ReturnType<typeof falling>>, posted: ToPhysics[]) =>
  ({
    ...{ s: { ready: true, told: true }, character: { hear: null }, onReady() {} },
    worker: { postMessage: (message: ToPhysics) => void posted.push(message) },
    ...{ bodies: world.bodies, ragdolls: world, wanted: { vehicles: new Set() } },
    ...{ carried: null, kept: null },
  }) as unknown as SessionParts

test('a ragdoll carried mid-fall into a fresh module falls on, each part at the velocity it had', async () => {
  const a = await falling()
  a.run(20)
  const before = partsOf(a)
  // Its parts named by its ragdoll and rank, as a session hands them on (`carryOut`).
  const asked: ToPhysics[] = []
  const carry = carryOut(sessionOf(a, asked))!
  const ask = asked[0] as Extract<ToPhysics, { type: 'carryOut' }>
  assert.deepEqual(Array.from(ask.bodies), a.made()[0].engines)
  const words = a.jolt.carryOut(ask.bodies, ask.vehicles)
  a.frame()
  a.step()
  const b = await falling()
  const told: ToPhysics[] = []
  const opened = sessionOf(b, told)
  // The same ragdoll is this world's own: its parts by their rank.
  const owner = b.made()[0].ragdoll
  const bodies = carry.bodies.map(({ rank, scale }) => ({ owner, rank, scale }))
  opened.carried = { ...carry, bodies, answer: { words, character: null }, answered: true }
  carryIn(opened)
  const taken = told[0] as Extract<ToPhysics, { type: 'carry' }>
  assert.deepEqual(Array.from(taken.bodies), b.made()[0].engines, 'by its own parts')
  b.jolt.carryIn(taken.words, taken.bodies, taken.vehicles)
  b.step()
  const [then, now] = [partsOf(a), partsOf(b)]
  assert.equal(now.length, then.length)
  const velocity = (after: number[], k: number) =>
    after.map((value, axis) => (value - before[k][axis]) / PHYSICS_STEP)
  then.forEach((after, k) => {
    const [kept, carried] = [velocity(after, k), velocity(now[k], k)]
    assert.ok(kept[1] < -2, `part ${k} falls at ${kept[1]} m/s`)
    assert.ok(gap(carried, kept) < 0.05, `part ${k}: ${carried} against ${kept}`)
  })
})

test('a body carried asleep is told asleep by the new module’s first step, where it rests', async () => {
  const a = await flatRig()
  const crate = a.cube(0, 0.5, 0)
  a.run(240)
  const words = a.jolt.carryOut(Uint32Array.of(engineIdOf(a.bodies, crate)), new Uint32Array(0))
  // Made awake 2 m up in the fresh module, its carried state read in after the commands.
  const b = await flatRig()
  const again = b.cube(0, 2, 0)
  b.run(0)
  b.jolt.carryIn(words, Uint32Array.of(engineIdOf(b.bodies, again)), new Uint32Array(0))
  const count = b.jolt.step(b.writer.take(), PHYSICS_STEP)
  const poses = b.jolt.poses(count)
  const at = Array.from({ length: count }, (_, r) => r * POSE_WORDS).find(
    (r) => (poses[r] & ~ASLEEP_BIT & BODY_INDEX) === again.physics!._index,
  )
  assert.ok(at !== undefined, 'its pose sent at the first step')
  assert.ok((poses[at] & ASLEEP_BIT) !== 0, 'asleep')
  const y = new Float32Array(poses.buffer, poses.byteOffset + (at + 2) * 4, 1)[0]
  assert.ok(Math.abs(y - 0.5) < 0.01, `where it rested: ${y}`)
})
