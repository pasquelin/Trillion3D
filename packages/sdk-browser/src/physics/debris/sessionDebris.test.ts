// The GPU debris of a world, on a device that runs the shipped step on the processor: which bodies it
// takes, the static world it is given, and how a body comes back to the module or ends.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cylinder } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { debrisWorld, floor, pebble } from './debrisWorld.fixture.ts'

type World = Awaited<ReturnType<typeof debrisWorld>>

/** A world over a floor, in `t`: its fake worker put back at the end. */
async function onFloor(t: { after(end: () => void): void }, ground = floor()) {
  const world = await debrisWorld()
  t.after(world.restore)
  world.scene.add(ground)
  world.frame()
  world.log.length = 0
  return { ...world, ground }
}

/** Whether the module was sent the body `mesh` holds. */
const inModule = ({ log }: Pick<World, 'log'>, mesh: { physics: unknown }) =>
  log.includes(`add ${(mesh.physics as { _index: number })._index}`)

test('a decorative ball flies on the GPU, the module told nothing of it, its row linked and drawn each frame', async (t) => {
  const world = await onFloor(t),
    ball = pebble(3)
  world.scene.add(ball)
  assert.equal(world.frame(), true, 'it is on its way: the next frame is asked')
  assert.deepEqual(world.log, [])
  assert.equal(world.drawn.linked.size, 1)
  const { moves } = world.drawn
  world.frame()
  assert.equal(world.drawn.moves, moves + 1)
})

test('a body that asks for what the GPU does not do stays in the module', async (t) => {
  const world = await onFloor(t)
  const asks = {
    plain: pebble(3, { decorative: false }),
    sensor: pebble(3, { sensor: true }),
    swept: pebble(3, { ccd: true }),
    channel: pebble(3, { collision: { channel: 'prop' } }),
    lopsided: pebble(3, { inertiaScale: [1, 2, 1] }),
    asleep: pebble(3, { startAwake: false }),
    drum: new Mesh(cylinder(0.1, 0.1, 0.2), pebble(0).material),
  }
  asks.drum.physics = { type: 'dynamic', decorative: true }
  const heard = pebble(3)
  heard.physics!.on('contactstart', () => {})
  const pushed = pebble(3)
  pushed.physics!.applyImpulse({ x: 1, y: 0, z: 0 })
  for (const mesh of [...Object.values(asks), heard, pushed]) world.scene.add(mesh)
  world.frame()
  for (const [name, mesh] of Object.entries({ ...asks, heard, pushed }))
    assert.equal(inModule(world, mesh), true, name)
  assert.equal(world.drawn.linked.size, 0)
})

test('debris rest on the static world they were given, and end there as any decorative body, at their exact pose', async (t) => {
  const world = await onFloor(t),
    ball = pebble(0.5)
  world.scene.add(ball)
  let frames = 0
  while ((await world.frames(1)) && frames < 600) frames++
  assert.ok(frames < 600, 'the world came to rest')
  assert.ok(Math.abs(ball.position.y - 0.1) < 0.01, `on the floor: ${ball.position.y}`)
  assert.equal(world.physics.session()!.stats.bodies, 1, 'the floor alone is simulated')
  assert.equal(world.drawn.linked.size, 0, 'its row is its own again')
  assert.deepEqual(world.log, [], 'the module never heard of it')
})

test('a static body that leaves, or that the page moves, is so for the debris', async (t) => {
  const world = await onFloor(t),
    ball = pebble(0.5)
  world.scene.add(ball)
  await world.frames(10)
  world.ground.position.y = -10.5
  await world.frames(120)
  ball.physics!.wake()
  assert.ok(ball.position.y < -5, `it fell past where the floor stood: ${ball.position.y}`)
})

test('a push, or a lost device, hands the debris to the module where they are, as they move', async (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  const world = await onFloor(t),
    pushed = pebble(20),
    other = pebble(20)
  world.scene.add(pushed, other)
  await world.frames(31)
  pushed.physics!.applyImpulse({ x: 1, y: 0, z: 0 })
  const { _index: one } = pushed.physics!
  assert.deepEqual(world.log, [`add ${one}`, `velocity ${one}`, `impulse ${one}`].slice(-4))
  assert.ok(pushed.position.y < 19.9, `where it fell to: ${pushed.position.y}`)
  assert.equal(inModule(world, other), false)
  world.fake.lose('gone')
  await world.frames(2)
  assert.equal(inModule(world, other), true)
  assert.ok(other.physics!.velocity.y < -1, 'moving as it moved')
  assert.equal(warned.mock.callCount(), 1, 'said once')
  const late = pebble(5)
  world.scene.add(late)
  await world.frames(1)
  assert.equal(inModule(world, late), true, 'and none flies there any more')
  assert.equal(warned.mock.callCount(), 1)
})

test('water, or a body that moves and stops debris, keeps them all in the module, said once', async (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  const world = await onFloor(t),
    ball = pebble(20),
    next = pebble(20)
  world.scene.add(ball)
  await world.frames(2)
  world.physics.handle.water = { waves: [], level: 0 }
  await world.frames(1)
  assert.equal(inModule(world, ball), true)
  assert.equal(world.log.filter((said) => said.startsWith('wake')).length, 0)
  world.scene.add(next)
  await world.frames(1)
  assert.equal(inModule(world, next), true)
  assert.equal(warned.mock.callCount(), 1)
  assert.match(String(warned.mock.calls[0].arguments[0]), /water/)
})

test('a velocity the page writes to a debris is the one the module is told, the other kept as it flew', async (t) => {
  const world = await onFloor(t),
    ball = pebble(20)
  world.scene.add(ball)
  await world.frames(31)
  ball.physics!.angularVelocity.set(0, 3, 0)
  assert.equal(inModule(world, ball), true)
  assert.deepEqual([...ball.physics!.angularVelocity.elements], [0, 3, 0])
  assert.ok(ball.physics!.velocity.y < -1, 'it falls on')
})
