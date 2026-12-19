// The compiled tiles the GPU debris meet: one tree a placement, its mirrored placements, a tile that
// moves, what is held of them and how much, then a world whose ball never falls through a tile whose triangles are on their way.
import test from 'node:test'
import assert from 'node:assert/strict'
import type {
  DebrisDriver,
  StaticTree,
} from '../../../../physics-jolt-wasm/drivers/debris-gpu/index.ts'
import { createDebrisTiles } from './debrisTiles.ts'
import { createDebrisReach } from './debrisReach.ts'
import { debrisWorld, pebble, treeOf } from './debrisWorld.fixture.ts'
import type { TreeAsk } from './tileTrees.ts'
import { compiledModel, cooked, landed, place, stubFetch, tile } from '../tiles/tiles.fixture.ts'
import { locate, type Placed } from '../tiles/tilePlace.ts'

/** A square of `half` metres a side each way at y = 0, its faces up: two triangles, no corner shared. */
const square = (half: number) =>
  Float32Array.from([
    ...[-half, 0, -half, -half, 0, half, half, 0, half],
    ...[-half, 0, -half, half, 0, half, half, 0, -half],
  ])

/** Tiles beside a driver that lists the trees it is given, what the worker was asked, and the shapes it
 *  was told to forget. */
function tiles(most?: number) {
  const on = new Map<number, StaticTree>(),
    asked: TreeAsk[] = [],
    forgotten: number[] = []
  const driver = {
    addStaticTree: (index: number, tree: StaticTree) => on.set(index, tree),
    removeStatic: (index: number) => on.delete(index),
  } as unknown as DebrisDriver
  const of = createDebrisTiles(
    () => driver,
    (message) =>
      void (message.type === 'tileTree' ? asked.push(message) : forgotten.push(message.handle)),
    most,
  )
  /** The worker answers question `k` with a square, then a frame runs. */
  const answer = (k: number) => {
    of.answered(treeOf(asked[k], square(1)))
    of.settle()
  }
  return { ...of, on, asked, forgotten, answer }
}
const model = compiledModel()
/** A placement `x` metres along of the shape `handle`, that `holders` hold. */
function placedAt(x: number, handle: number, holders: number, scale = [1, 1, 1]) {
  const instance = { ...place(0), position: [x, 0, 0], scale }
  const p = { model, instance, box: new Float64Array(6), shape: { handle, holders, tile: tile() } }
  locate(p as unknown as Placed)
  return p as unknown as Placed
}

test('each placement asks for its tree once, and the shape is forgotten when the last has its own', () => {
  const held = tiles(),
    { on, asked, forgotten } = held
  held.joined(1, placedAt(0, 7, 2))
  held.settle()
  held.settle()
  assert.deepEqual([asked.length, asked[0].handle, asked[0].position], [1, 7, [0, 0, 0]])
  assert.equal(held.waitsNear([0, 5, 0], 1), false)
  assert.equal(held.waitsNear([0, 1.5, 0], 1), true, 'its box lies half a metre away')
  held.answer(0)
  assert.deepEqual([...on.keys()], [1])
  assert.deepEqual([held.waits(), forgotten], [false, []], 'the other placement may want it')
  held.joined(2, placedAt(10, 7, 2))
  held.settle()
  held.answer(1)
  assert.deepEqual(
    [...on.values()].map(({ centre }) => centre),
    [
      [0, 0, 0],
      [10, 0, 0],
    ],
  )
  assert.deepEqual(forgotten, [7])
  assert.equal(held.left(2), true)
  assert.equal(held.left(2), false)
  assert.equal(on.size, 1)
})

test('a tile that moves is asked for once it stands still, and an answer to where it was is dropped', () => {
  const held = tiles(),
    { on, asked, forgotten } = held
  held.joined(1, placedAt(0, 7, 1))
  held.settle()
  for (let n = 0; n < 5; n++) {
    held.moved(1)
    assert.equal(held.settle(), true, 'the next frame may ask')
  }
  assert.equal(asked.length, 1)
  held.answer(0)
  assert.deepEqual([on.size, held.waits(), asked.length], [0, true, 2])
  held.answer(1)
  assert.deepEqual([on.size, held.waits(), forgotten], [1, false, [7]])
  held.moved(1)
  assert.equal(on.size, 0, 'it stands there no more')
  held.left(1)
  assert.deepEqual(forgotten, [7], 'forgotten already')
})

test('a tile past the most the GPU holds refuses all debris, until another leaves it the room', () => {
  const held = tiles(3)
  held.joined(1, placedAt(0, 7, 1))
  held.joined(2, placedAt(10, 8, 1))
  held.settle()
  assert.equal(held.asked.length, 1, 'no tree is built for the one there is no room for')
  held.answer(0)
  assert.match(held.refusal()!, /more than/)
  held.left(1)
  held.settle()
  held.answer(1)
  assert.equal(held.refusal(), undefined)
  assert.deepEqual([...held.on.keys()], [2])
})

test('a mirrored placement keeps its faces outward', () => {
  const held = tiles()
  held.joined(1, placedAt(0, 7, 1, [-2, 1, 1]))
  held.settle()
  held.answer(0)
  const { triangles, centre, half } = held.on.get(1)!
  const [a, b, c] = [0, 4, 8].map((k) => triangles.subarray(k, k + 3))
  const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])
  assert.ok(up > 0, 'up still')
  assert.deepEqual(
    [...centre, ...half].map((v) => Math.round(v * 1e6) / 1e6 + 0),
    [0, 0, 0, 2, 0, 1],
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
