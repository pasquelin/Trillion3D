// The compiled tiles the GPU debris meet: one read a shape, its mirrored placements, what is held of it
// and how much, then a world whose ball never falls through a tile whose triangles are on their way.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Body } from '../../../../physics-jolt-wasm/web/src/body.ts'
import type { DebrisDriver } from '../../../../physics-jolt-wasm/drivers/debris-gpu/index.ts'
import { createDebrisTiles } from './debrisTiles.ts'
import { createDebrisReach } from './debrisReach.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { debrisWorld, pebble } from './debrisWorld.fixture.ts'
import { compiledModel, cooked, landed, place, stubFetch, tile } from '../tiles/tiles.fixture.ts'
import { locate, type Placed } from '../tiles/tilePlace.ts'

/** A square of `half` metres a side each way at y = 0, its faces up: two triangles, no corner shared. */
const square = (half: number) =>
  Float32Array.from([
    ...[-half, 0, -half, -half, 0, half, half, 0, half],
    ...[-half, 0, -half, half, 0, half, half, 0, -half],
  ])

/** Tiles beside a driver that lists what it is given and what leaves it, and what was asked. */
function tiles(most?: number) {
  const on = new Map<number, Body>(),
    asked: number[] = []
  const driver = {
    addStatic: (index: number, body: Body) => on.set(index, body),
    removeStatic: (index: number) => on.delete(index),
  } as unknown as DebrisDriver
  const of = createDebrisTiles(
    () => driver,
    (handle) => asked.push(handle),
    most,
  )
  return { ...of, on, asked }
}
const model = compiledModel()
/** A placement `x` metres along of the shape `handle`, that `holders` hold. */
function placedAt(x: number, handle: number, holders: number, scale = [1, 1, 1]) {
  const instance = { ...place(0), position: [x, 0, 0], scale }
  const p = { model, instance, box: new Float64Array(6), shape: { handle, holders, tile: tile() } }
  locate(p as unknown as Placed)
  return p as unknown as Placed
}

test('the triangles of a shape are read once for its placements, and held until the last has them', () => {
  const held = tiles(),
    { on, asked } = held
  held.joined(1, placedAt(0, 7, 2))
  held.settle()
  held.settle()
  assert.deepEqual(asked, [7])
  assert.equal(held.waitsNear([0, 5, 0], 1), false)
  assert.equal(held.waitsNear([0, 1.5, 0], 1), true, 'its box lies half a metre away')
  held.answered(7, square(1))
  held.settle()
  assert.deepEqual([...on.keys()], [1])
  assert.equal(held.waits(), false)
  held.joined(2, placedAt(10, 7, 2))
  held.settle()
  assert.deepEqual([...on.keys()], [1, 2])
  assert.deepEqual(asked, [7], 'no second read for the second placement')
  held.moved(1)
  assert.deepEqual([...on.keys()], [2], 'it stands there no more')
  held.settle()
  assert.deepEqual(asked, [7, 7], 'every placement had them: they were let go of')
  assert.equal(held.left(2), true)
  assert.equal(held.left(2), false)
  assert.equal(on.size, 0)
})

test('a tile past the most the GPU holds refuses all debris, until another leaves it the room', () => {
  const held = tiles(3)
  held.joined(1, placedAt(0, 7, 1))
  held.joined(2, placedAt(10, 8, 1))
  held.settle()
  held.answered(7, square(1))
  held.answered(8, square(1))
  held.settle()
  assert.match(held.refusal()!, /more than/)
  held.left(1)
  held.settle()
  assert.equal(held.refusal(), undefined)
  assert.deepEqual([...held.on.keys()], [2])
})

test('a mirrored placement keeps its faces outward', () => {
  const held = tiles()
  held.joined(1, placedAt(0, 7, 1, [-2, 1, 1]))
  held.settle()
  held.answered(7, square(1))
  held.settle()
  const { shape, rotation } = held.on.get(1)!
  assert.ok(shape.type === 'mesh')
  const turn = new Quaternion().fromArray(Array.from(rotation))
  const positions = Float64Array.from(shape.positions),
    { indices } = shape
  for (let k = 0; k < positions.length; k += 3)
    positions.set(new Vector3().fromArray(positions, k).applyQuaternion(turn).elements, k)
  const at = (k: number) => [...positions.subarray(3 * indices[k], 3 * indices[k] + 3)]
  const [a, b, c] = [at(0), at(1), at(2)]
  const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])
  assert.ok(up > 0, 'up still')
  assert.deepEqual(
    [...positions.subarray(0, 3)].map((v) => Math.round(v * 1e6) / 1e6 + 0),
    [2, 0, -1],
  )
})

test('no body thrown, spun and fallen goes past the reach it is given', () => {
  const reach = createDebrisReach([0, -10, 0])
  reach.pass(3)
  const one = reach.launch([0, 0, 0], [3, 4, 0], [0, 0, 0], 1, 0)
  for (let n = 0; n < 100; n++) reach.pass(0.01)
  const gone = Math.hypot(3, 4 - 5)
  assert.ok(reach.of(one) >= gone && reach.of(one) < 12, `${reach.of(one)}`)
})

/** A world of one compiled tile, a 2 m square at the origin, once its body is in the module. */
async function onTile(t: { after(end: () => void): void }) {
  const { fetch } = globalThis
  const world = await debrisWorld()
  t.after(() => ((globalThis.fetch = fetch), world.restore()))
  stubFetch(
    cooked([{ kind: 'mesh', tiles: [{ ...tile(), bounds: [-1, 0, -1, 1, 0, 1] }] }], [place(0)]),
    new Uint8Array(4),
  )
  const compiled = compiledModel()
  world.scene.add(compiled)
  for (let n = 0; n < 6; n++) {
    world.frame()
    await landed()
  }
  world.frame()
  return { ...world, compiled }
}
const isIn = (log: string[], { physics }: { physics: unknown }) =>
  log.includes(`add ${(physics as { _index: number })._index}`)

test('near a tile on its way a debris is the module’s, far from it the GPU’s; once read, they rest on it', async (t) => {
  const world = await onTile(t),
    [near, far, late] = [pebble(0.5), pebble(40), pebble(0.5)]
  assert.equal(world.read.length, 1, 'its triangles asked once')
  world.scene.add(near, far)
  await world.frames(1)
  assert.equal(isIn(world.log, near), true)
  assert.equal(isIn(world.log, far), false)
  world.tell(world.read[0], square(1))
  await world.frames(1)
  world.scene.add(late)
  await world.frames(1)
  assert.equal(isIn(world.log, late), false)
  let frames = 0
  for (; late.position.y === 0.5 && frames < 400; frames += 10) await world.frames(10)
  assert.ok(Math.abs(late.position.y - 0.1) < 0.01, `on the tile: ${late.position.y}`)
})

test('a tile its model moves while a debris flies near takes it to the module', async (t) => {
  const world = await onTile(t),
    ball = pebble(0.8)
  world.tell(world.read[0], square(1))
  await world.frames(1)
  world.scene.add(ball)
  await world.frames(2)
  assert.equal(isIn(world.log, ball), false)
  world.compiled.position.y = -0.25
  world.compiled.updateMatrixWorld(true)
  world.physics.session()!.pose(world.compiled)
  await world.frames(2)
  assert.equal(isIn(world.log, ball), true, 'moved, its triangles asked again')
  assert.equal(world.read.length, 2)
})

test('a module that reads no triangle keeps every debris, said once', async (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  const world = await onTile(t),
    [first, second] = [pebble(40), pebble(40)]
  world.tell(world.read[0], new Float32Array(0))
  await world.frames(1)
  world.scene.add(first)
  await world.frames(1)
  world.scene.add(second)
  await world.frames(1)
  assert.ok(isIn(world.log, first) && isIn(world.log, second))
  assert.equal(warned.mock.callCount(), 1)
  assert.match(String(warned.mock.calls[0].arguments[0]), /reads no triangle/)
})
