import test from 'node:test'
import assert from 'node:assert/strict'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import {
  BODY_INDEX,
  FILTER_WORDS,
  GENERATION_SHIFT,
  MOTION,
  OP,
} from '../../../../sdk-core/src/physics/layout.ts'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { hitCoordinate, startModule } from '../module.fixture.ts'
import { body } from '../records.fixture.ts'
import { createCookedBodies } from './cookedBodies.ts'
import { createNodeFollower } from '../followNode.ts'
import { createMoveFollower } from '../nodePose.ts'
import { createPosePlacer } from '../placer.ts'
import { createPhysicsPoses } from '../poses.ts'
import { moversOf, moversWalk } from '../tiles/tilePlace.ts'
import { cookedParts } from '../tiles/tileShapes.fixture.ts'
import {
  crate,
  crateAndLift,
  landed,
  lift,
  modelStreamer,
  streamedModel,
} from '../tiles/tiles.fixture.ts'
import { poseRecord } from '../worker.fixture.ts'

/** Where the moving bodies of `bodies` want ground (`moversOf`), over a list it reused: its
 *  front alone. */
const moversIn = (bodies: ReturnType<typeof modelStreamer>['bodies']) => {
  const out = [9, 9, 9, 9, 9, 9, 9, 9]
  return out.slice(0, moversOf(bodies.slots, bodies.state.velocity, moversWalk(out)))
}
const close = (a: ArrayLike<number>, b: number[]) => b.every((v, i) => Math.abs(a[i] - v) < 1e-6)

test('a declared dynamic body simulates, and its compiled node is drawn where it is simulated', async () => {
  const streamed = await streamedModel(crateAndLift, new Uint8Array(4), {}, 1, [crate, lift])
  const { tiles, scene, model, writer, bodies, errors } = streamed
  const [node, still] = model.children
  tiles.update([0, 0, 0], 1000)
  await landed()
  const words = writer.take()
  assert.deepEqual(errors, [])
  assert.deepEqual([words[0], words[2], words[5]], [OP.add, MOTION.dynamic, 0], 'dynamic, awake')
  assert.equal(bodies.count.bodies, 2, 'the two bodies, neither node’s tile doubling them')
  const id = words[1]
  // Its model moved: the body is put where its node is now drawn.
  model.position.set(1, 0, 0)
  model.updateMatrixWorld(true)
  createNodeFollower(
    bodies,
    writer,
    tiles,
    () => {},
    () => {},
  )(model)
  const moved = writer.take()
  // Commands of 9 words: the kinematic one driven by its model, the dynamic one by its node.
  const at = [0, 9].find((w) => moved[w] === OP.teleport)!
  assert.deepEqual(
    [moved[at + 1], ...new Float32Array(moved.buffer, (at + 2) * 4, 3)],
    [id & BODY_INDEX, 1, 2, 0],
  )
  // A tick: its node is drawn at the simulated pose, local to its model; the other one stays.
  const poses = createPhysicsPoses(8, scene)
  const posed = { ...bodies, retire() {} }
  const half = Math.SQRT1_2
  poses.receive(poseRecord(id, [1, 0.5, 0, 0, half, 0, half]), 1, posed, 0)
  poses.apply(posed, 1, false)
  assert.ok(close(node.position.elements, [0, 0.5, 0]), `${node.position.toArray()}`)
  assert.ok(close(node.quaternion.elements, [0, half, 0, half]), 'turned as simulated')
  assert.ok(close(node.scale.elements, [1, 1, 1]), 'its scale kept')
  node.updateWorldMatrix(true, false)
  assert.ok(close(node.matrixWorld.elements.slice(12), [1, 0.5, 0]), 'drawn where simulated')
  assert.ok(close(still.position.elements, [10, 0, 0]), 'the kinematic node left alone')
  // It wants ground around it as any mover: its radius, at its drawn place.
  assert.deepEqual(moversIn(bodies), [1, 0.5, 0, 1])
})

test('a model with no dynamic body moves no node and wants no ground for one', async () => {
  const alone = { ...crateAndLift, bodies: [lift] }
  const { tiles, bodies, writer } = await streamedModel(alone, new Uint8Array(4), {}, 1, [lift])
  tiles.update([0, 0, 0], 1000)
  await landed()
  const words = writer.take()
  // The kinematic body's filter, the module knowing none of that kind, comes first.
  assert.equal(words[0], OP.filter)
  assert.deepEqual([words[FILTER_WORDS], words[FILTER_WORDS + 2]], [OP.add, MOTION.kinematic])
  assert.equal(bodies.nested.size, 0, 'no node moved by the physics')
  assert.deepEqual(moversIn(bodies), [])
})

test('a model moved before its body’s tick is drawn carries its node, never back where it was', async () => {
  const streamed = await streamedModel(crateAndLift, new Uint8Array(4), {}, 1, [crate, lift])
  const { tiles, scene, model, writer, bodies } = streamed
  const [node] = model.children
  tiles.update([0, 0, 0], 1000)
  await landed()
  const id = writer.take()[1]
  const poses = createPhysicsPoses(8, scene)
  const posed = { ...bodies, retire() {} }
  poses.receive(poseRecord(id, [0, 1, 0, 0, 0, 0, 1]), 1, posed, 0)
  // The page moves the model (`session.pose`): its body is put where the node now stands.
  model.position.set(3, 0, 0)
  model.updateMatrixWorld(true)
  tiles.moved(model)
  poses.follow(model)
  poses.apply(posed, 1, false)
  assert.ok(close(node.position.elements, [0, 2, 0]), `${node.position.toArray()}`)
  node.updateWorldMatrix(true, false)
  assert.ok(close(node.matrixWorld.elements.slice(12), [3, 2, 0]), 'carried by its model')
})

test('a page moving a compiled node puts its body there, not back where its last tick left it', async () => {
  const streamed = await streamedModel(crateAndLift, new Uint8Array(4), {}, 1, [crate, lift])
  const { tiles, model, writer, bodies } = streamed
  const [node] = model.children
  tiles.update([0, 0, 0], 1000)
  await landed()
  writer.take()
  const followed: Object3D[] = []
  node.position.set(0, 5, 0)
  createMoveFollower(bodies.nested, writer, (moved) => followed.push(moved))(node)
  const words = writer.take()
  assert.deepEqual([words[0], ...new Float32Array(words.buffer, 8, 3)], [OP.teleport, 0, 5, 0])
  assert.deepEqual(followed, [node], 'drawn from where it stands')
  createMoveFollower(bodies.nested, writer, () => {})(new Object3D())
  assert.equal(writer.take().length, 0, 'a node elsewhere moves no body')
})

test('a body inside a dynamic body’s subtree keeps its node’s tile out when that body leaves', async () => {
  const inner = { ...lift, node: 2 }
  const { model, writer, bodies } = modelStreamer({}, 1, [crate, inner])
  const [top] = model.children
  model._nodeAt = (i: number) => (i === 0 ? { node: top, indices: [0, 2], radius: 1 } : null)
  const rigid = createCookedBodies(cookedParts(writer, bodies))
  rigid.open(model, [crate, inner], new AbortController().signal)
  await landed()
  const holds = () => [0, 1, 2].map((node) => rigid.holds(model, node))
  assert.deepEqual(holds(), [true, false, true], 'the dynamic subtree and the inner node')
  const owners = Array.from({ length: 8 }, (_, slot) => bodies.slots.at(slot))
  const falling = owners.find((owner) => owner && 'body' in owner && owner.body.moves)
  rigid.refused(falling as Parameters<typeof rigid.refused>[0])
  assert.deepEqual(holds(), [false, false, true], 'the inner body still stands for its node')
})

test('a kinematic body driven to its node reaches it over its frame’s fixed steps and stops there: never past it, never drifting on, nor launched by a move back', async () => {
  const jolt = await startModule()
  const writer = new CommandWriter()
  // A kinematic box of 1 m in slot 0, its top 0.5 m up; a ray down on it reads its top.
  writer.add(body(1 << GENERATION_SHIFT, MOTION.kinematic, 0, 0.5))
  jolt.step(writer.take(), 0)
  const top = () => hitCoordinate(jolt, [0, 5, 0], [0, -10, 0])
  const frame = (y: number, steps: number) => {
    writer.moveKinematic(0, [0, y, 0], [0, 0, 0, 1])
    const words = writer.take()
    jolt.step(words, PHYSICS_STEP, words.length, steps)
  }
  // Its node 1 m up in a frame of two fixed steps: half-way after the first, there after the second.
  frame(1, 2)
  const half = top()
  jolt.step(null, PHYSICS_STEP)
  const there = top()
  for (let s = 0; s < 60; s++) jolt.step(null, PHYSICS_STEP)
  const still = top()
  assert.ok(Math.abs(half - 1) < 1e-3, `half-way after the frame's first step (top ${half} m)`)
  assert.ok(Math.abs(there - 1.5) < 1e-3, `at its node after the second (top ${there} m)`)
  assert.ok(Math.abs(still - 1.5) < 1e-3, `its node still, it stays (top ${still} m)`)
  // Its node back down at once, in a frame of one step: there, and stopped.
  frame(0, 1)
  for (let s = 0; s < 60; s++) jolt.step(null, PHYSICS_STEP)
  const back = top()
  assert.ok(Math.abs(back - 0.5) < 1e-3, `back at its node and stopped (top ${back} m)`)
})

test('a kinematic body moved in a frame of no step, then again in a frame of two, runs the last move over both its steps: one count a body, never cut short by the move it replaced', async () => {
  const jolt = await startModule()
  const writer = new CommandWriter()
  writer.add(body(1 << GENERATION_SHIFT, MOTION.kinematic, 0, 0.5))
  jolt.step(writer.take(), 0)
  const top = () => hitCoordinate(jolt, [0, 5, 0], [0, -10, 0])
  const move = (y: number, dt: number, steps: number) => {
    writer.moveKinematic(0, [0, y, 0], [0, 0, 0, 1])
    const words = writer.take()
    jolt.step(words, dt, words.length, steps)
  }
  // Its node 1 m up in a frame of no step, then 2 m up in a frame of two.
  move(1, 0, 1)
  move(2, PHYSICS_STEP, 2)
  const half = top()
  jolt.step(null, PHYSICS_STEP)
  const there = top()
  for (let s = 0; s < 30; s++) jolt.step(null, PHYSICS_STEP)
  const still = top()
  assert.ok(Math.abs(half - 1.5) < 1e-3, `half-way after the frame's first step (top ${half} m)`)
  assert.ok(Math.abs(there - 2.5) < 1e-3, `at its node after the second (top ${there} m)`)
  assert.ok(Math.abs(still - 2.5) < 1e-3, `its node still, it stays (top ${still} m)`)
})

test('nested nodes are posed parents first, whatever order their slots are written in', () => {
  const root = new Object3D(),
    parent = new Object3D(),
    child = new Object3D()
  root.add(parent)
  parent.add(child)
  child.position.set(0, 1, 0)
  root.updateMatrixWorld(true)
  const placer = createPosePlacer(4, root)
  placer.bindNode(1, 0, parent, [1, 1, 1])
  placer.bindNode(0, 0, child, [1, 1, 1])
  placer.position.set([5, 1, 0], 0)
  placer.position.set([5, 0, 0], 3)
  placer.begin()
  placer.commit(Int32Array.of(0, 1), 2)
  placer.end()
  assert.ok(close(child.position.elements, [0, 1, 0]), `${child.position.toArray()}`)
  assert.ok(close(parent.position.elements, [5, 0, 0]))
})
