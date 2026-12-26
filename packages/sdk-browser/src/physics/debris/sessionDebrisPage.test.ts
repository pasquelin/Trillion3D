// What the page does to a debris, or to the world under it, while it flies on the GPU.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group, type Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { createWorldMembers } from '../../session/world/members.ts'
import { worldPoseOf } from '../bodies/bodyFrame.ts'
import { fieldOf } from '../heightField.fixture.ts'
import { inModule, onFloor, pebble } from './debrisWorld.fixture.ts'

test('a mesh the page gives another body and moves, or takes out and moves, stands where it was put', async (t) => {
  const world = await onFloor(t),
    remade = pebble(20),
    gone = pebble(20)
  world.scene.add(remade, gone)
  await world.frames(31)
  remade.physics = { type: 'dynamic', decorative: true }
  remade.position.set(5, 8, 0)
  world.scene.remove(gone)
  gone.position.set(7, 1, 0)
  await world.frames(1)
  assert.deepEqual([...remade.position.elements], [5, 8, 0])
  assert.deepEqual([...gone.position.elements], [7, 1, 0])
})

test('a debris in the slot of one that landed is read at its own speed', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const world = await onFloor(t),
    first = pebble(20),
    second = pebble(20)
  world.scene.add(first)
  await world.frames(16)
  const { _index: slot } = first.physics!
  world.scene.remove(first)
  await world.frames(1)
  world.scene.add(second)
  await world.frames(31)
  assert.equal(second.physics!._index, slot)
  world.fake.lose('gone')
  await world.frames(2)
  assert.ok(second.physics!.velocity.y < -1, `${second.physics!.velocity.y}`)
})

test('a scene moved as they fly leaves them where they flew, not where they started', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const world = await onFloor(t),
    ball = pebble(20)
  world.scene.add(ball)
  await world.frames(31)
  world.scene.position.set(100, 0, 0)
  await world.frames(1)
  assert.equal(inModule(world, ball), true)
  assert.ok(ball.position.y < 19.9, `${ball.position.y}`)
  const { _index: slot } = ball.physics!
  const made = world.added.find(({ index }) => index === slot)!
  assert.ok(Math.abs(made.position[0] - 100) < 1e-6, 'its body stands where the scene draws it')
})

test('a debris the page only turns goes on from where it flew, turned', async (t) => {
  const world = await onFloor(t),
    ball = pebble(20),
    remade = pebble(20)
  world.scene.add(ball, remade)
  await world.frames(31)
  ball.quaternion.set(0, 1, 0, 0)
  remade.physics = { type: 'dynamic', decorative: true }
  remade.quaternion.set(0, 1, 0, 0)
  await world.frames(1)
  for (const { position, quaternion } of [ball, remade]) {
    assert.ok(position.y < 19.9, `${position.y}`)
    assert.equal(quaternion.y, 1)
  }
})

test('a debris picked up in flight keeps the place the page gives it in its new parent', async (t) => {
  const world = await onFloor(t),
    hand = new Group(),
    ball = pebble(20)
  hand.position.set(50, 0, 0)
  world.scene.add(hand, ball)
  await world.frames(31)
  ball.physics = null
  hand.add(ball)
  ball.position.set(0, 1, 0)
  await world.frames(2)
  assert.deepEqual([...ball.position.elements], [0, 1, 0])
})

/** A ball whose turn in flight is not the one it started at. */
function spinning() {
  const ball = pebble(20)
  ball.physics!.angularVelocity.set(0, 3, 0)
  return ball
}

test('a debris attached to a hand in flight stays where it flew, whole in its new parent', async (t) => {
  const world = await onFloor(t),
    hand = new Group(),
    ball = spinning()
  hand.position.set(50, 0, 0)
  hand.quaternion.set(0, Math.SQRT1_2, 0, Math.SQRT1_2)
  world.scene.add(hand, ball)
  await world.frames(31)
  ball.physics = null
  hand.attach(ball)
  await world.frames(2)
  const { position } = worldPoseOf(ball)
  assert.ok(Math.abs(position[0]) < 1e-4 && Math.abs(position[2]) < 1e-4, `${position}`)
  assert.ok(position[1] < 19.9 && position[1] > 10, `${position[1]}`)
})

test('a debris attached to a hand that moves before the next frame stays where the hand took it', async (t) => {
  const world = await onFloor(t),
    hand = new Group(),
    ball = spinning()
  hand.position.set(50, 0, 0)
  world.scene.add(hand, ball)
  await world.frames(31)
  ball.physics = null
  const flown = ball.position.y
  assert.ok(flown < 19.9 && flown > 10, `${flown}`)
  hand.attach(ball)
  hand.position.set(50, 3, 0)
  await world.frames(2)
  assert.equal(ball.parent, hand)
  const { position } = worldPoseOf(ball)
  assert.ok(Math.abs(position[0]) < 1e-4 && Math.abs(position[2]) < 1e-4, `${position}`)
  assert.ok(Math.abs(position[1] - (flown + 3)) < 1e-4, `${position[1]} for ${flown + 3}`)
})

test('a debris put under another node with its body is made in the module ahead of any command', async (t) => {
  for (const scale of [1, 2])
    for (const pick of [
      (hand: Group, ball: Mesh) => hand.attach(ball),
      (hand: Group, ball: Mesh) => (hand.add(ball), ball.position.set(0, 1, 0)),
    ]) {
      const world = await onFloor(t),
        hand = new Group(),
        ball = spinning()
      hand.position.set(50, 0, 0)
      hand.scale.set(scale, scale, scale)
      world.scene.add(hand, ball)
      await world.frames(31)
      const slot = ball.physics!._index
      world.log.length = 0
      pick(hand, ball)
      const told = world.log.filter((line) => line.endsWith(` ${slot}`))
      assert.equal(told[0], `add ${slot}`, told.join())
    }
})

test('a height that is no number written to a ground hands the debris over, and fails no frame', async (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  const field = fieldOf(9, () => 0),
    ground = new Mesh(pebble(0).geometry, new Material('meshStandard'))
  ground.physics = { type: 'static', shape: field }
  const world = await onFloor(t, ground),
    ball = pebble(20)
  world.scene.add(ball)
  await world.frames(2)
  assert.equal(inModule(world, ball), false)
  ;(field.heights as Float32Array)[40] = NaN
  ground.physics!.writeHeightField('heights', { x: 0, z: 0, width: 9, depth: 9 })
  await world.frames(1)
  assert.equal(inModule(world, ball), true)
  assert.match(warned.mock.calls.map((call) => String(call.arguments[0])).join(), /no number/)
})

test('a camera that sees without end flies them all the same', async (t) => {
  const world = await onFloor(t),
    ball = pebble(20)
  world.camera.far = Infinity
  world.scene.add(ball)
  await world.frames(3)
  assert.equal(world.drawn.linked.size, 1)
})

// Mutant: `hung` still in `applyDiffs` (`../../session/world/members.ts`), red: it flies on, linked.
test('a debris given a child in flight is handed over, its child to follow it', async (t) => {
  const world = await onFloor(t),
    ball = pebble(20),
    lamp = new Group(),
    members = createWorldMembers(world.scene, () => {}),
    link = world.scene._link!
  const heard = link.structure.bind(link)
  link.structure = (parent) => {
    heard(parent)
    members.changed(parent as Object3D)
  }
  link.seatEpoch = () => members.hung
  members.changed(world.scene)
  world.scene.add(ball, lamp)
  members.take()
  await world.frames(31)
  assert.equal(world.drawn.linked.size, 1, 'it flies on the GPU')
  world.scene.remove(lamp)
  ball.add(lamp)
  members.take()
  await world.frames(1)
  assert.equal(world.drawn.linked.size, 0, 'the page poses it')
  assert.ok(ball.position.y < 19.9, `${ball.position.y}`)
})
