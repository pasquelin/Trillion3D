// The byte measure first: it sets the optimiser's flags before any step is compiled.
import { grown, SAMPLES } from '../../frame/scale/scaleControlAlloc.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { BODY_INDEX, FLAG, OP } from '../../../../sdk-core/src/physics/layout.ts'
import { DEFAULT_PHYSICS_BUDGET } from '../../../../sdk-core/src/physics/options.ts'
import type { CookedSoftBody } from '../../../../sdk-core/src/physics/cooked.ts'
import { plane } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { createCookedSoftBodies } from './cookedSoft.ts'
import { startModule } from '../module.fixture.ts'
import { addSoft, at, settle, softWorld } from './soft.fixture.ts'
import { cookedParts, reads } from '../tiles/tileShapes.fixture.ts'
import {
  cellsOf,
  cooked,
  landed,
  modelStreamer,
  streamedModel,
  stubFetch,
} from '../tiles/tiles.fixture.ts'
import { FLAT } from '../records.fixture.ts'
import { SOFT_WORDS } from '../../../../sdk-core/src/physics/soft/softLayout.ts'

/** The golden cooked cloth (`tests/soft.rs`): 1 m of 2 × 2 squares in the xy plane,
 *  its vertices row by row from (−0.5, −0.5), pinned at its top corners, bend 0.01 rad/(N·m). */
const golden = async () =>
  new Uint8Array(
    await readFile(
      new URL('../../../../../tests/fixtures/physics/cloth-settings.bin', import.meta.url),
    ),
  )
const options = { type: 'cloth', pins: [6, 8], bend: 0.01 } as const
/** Its `physics.json` entry, laid flat 2 m up, its settings `bytes` long; its collider's matter
 *  declared, its own friction too. */
const cookedCloth = (bytes: number): CookedSoftBody => ({
  ...{ node: 0, position: [0, 2, 0], rotation: FLAT, scale: [1, 1, 1] },
  ...{ physics: { ...options, friction: 0.2 }, vertices: 9, pressure: 0 },
  ...{ friction: 0.9, restitution: 0.3 },
  settings: { url: 'cloth.bin', sha256: 'c'.repeat(64), bytes },
})
/** Its nine vertices, each its own: no two at one position. */
const own = { map: Uint32Array.from({ length: 9 }, (_, v) => v) }
/** The codes of the errors raised. */
const codes = (errors: { code: string }[]) => errors.map((e) => e.code)

test('a cooked cloth restores to the settings the page builds: laid flat, it swings the same', async () => {
  const built = await softWorld()
  addSoft(built, plane(1, 1, 2, 2), options, [0, 2, 0], { quaternion: FLAT })
  const restored = await softWorld()
  const record = { cooked: await golden(), pressure: 0 }
  addSoft(restored, plane(1, 1, 2, 2), options, [0, 2, 0], { quaternion: FLAT, record })
  const [a, b] = [settle(built, own, 1), settle(restored, own, 1)]
  assert.ok(Math.hypot(...at(b, 0).map((x, k) => x - [-0.5, -0.5, 0][k])) > 0.3, 'it swung')
  assert.ok(Math.hypot(...at(b, 6).map((x, k) => x - [-0.5, 0.5, 0][k])) < 1e-4, 'its pin held')
  for (let i = 0; i < a.length; i++)
    assert.ok(Math.abs(a[i] - b[i]) < 1e-5, `${i}: ${a[i]} ${b[i]}`)
})

/** A model at the origin, scaled by `scale`, whose `physics.json` carries the golden cloth laid
 *  flat 2 m up, streamed within `softVertices`: the words written, the bodies, the errors. */
async function opened(softVertices = DEFAULT_PHYSICS_BUDGET.softVertices, scale = 1) {
  const bytes = await golden()
  const file = cooked([], [], [cookedCloth(bytes.length)])
  return { ...(await streamedModel(file, bytes, { softVertices }, scale)), bytes }
}

test('a compiled model’s cooked cloth is made from its settings alone and moves from the first steps', async () => {
  const { scene, model, writer, bodies, tiles, errors, bytes } = await opened()
  const words = writer.take()
  assert.deepEqual(errors, [])
  assert.equal(words[0], OP.soft)
  assert.deepEqual([words[19], words[20], words[21]], [0, 0, bytes.length], 'no vertex, no corner')
  assert.deepEqual([...new Uint8Array(words.buffer, SOFT_WORDS * 4, bytes.length)], [...bytes])
  const matter = [...new Float32Array(words.buffer, 12 * 4, 2)]
  assert.deepEqual(matter, [Math.fround(0.2), Math.fround(0.3)], 'its options over its collider')
  assert.equal(bodies.count.softVertices, 9, 'counted against the budget')
  const jolt = await startModule()
  writer.gravity([0, -9.81, 0])
  jolt.step(writer.take(), 0)
  jolt.step(words, 0)
  const swung = settle(jolt, own, 0.25)
  assert.ok(Math.hypot(...at(swung, 0).map((x, k) => x - [-0.5, -0.5, 0][k])) > 0.05, 'it moves')
  assert.equal(tiles.modelOf(words[1]), model, 'a ray on it names its model')
  scene.remove(model)
  tiles.scan(scene)
  assert.equal(writer.take()[0], OP.remove, 'out with its model')
  assert.equal(bodies.count.softVertices, 0)
  assert.equal(tiles.modelOf(words[1]), null)
})

test('a model opened again before its settings arrive holds its cooked cloth once', async () => {
  const { model, writer, bodies } = await opened()
  writer.take()
  const softs = createCookedSoftBodies(cookedParts(writer, bodies))
  softs.open(model, [cookedCloth(1)], new AbortController().signal)
  softs.open(model, [cookedCloth(1)], new AbortController().signal)
  await landed()
  assert.equal(bodies.count.softVertices, 9 + 9, 'the streamer’s cloth, and this opening’s once')
})

test('a late refusal of a cooked cloth its model opened again gives back no slot', async () => {
  const { model, writer, bodies } = await opened()
  const softs = createCookedSoftBodies(cookedParts(writer, bodies))
  const owners = () => Array.from({ length: 8 }, (_, slot) => bodies.slots.at(slot)).filter(Boolean)
  const streamers = owners()
  softs.open(model, [cookedCloth(1)], new AbortController().signal)
  await landed()
  const [stale] = owners().filter((owner) => !streamers.includes(owner))
  softs.open(model, [cookedCloth(1)], new AbortController().signal)
  await landed()
  const held = owners()
  assert.ok(!held.includes(stale), 'opened again: the first cloth is out')
  softs.refused(stale as Parameters<typeof softs.refused>[0])
  assert.deepEqual(owners(), held, 'every slot kept by its body')
  assert.equal(bodies.count.softVertices, 9 + 9)
})

test('a model moved frame after frame carries its cooked cloth along, never made again', async () => {
  const { model, writer, bodies, tiles, fetched } = await opened()
  const id = writer.take()[1],
    index = id & BODY_INDEX
  for (let x = 1; x <= 5; x++) {
    model.position.set(x, 0, 0)
    model.updateMatrixWorld(true)
    tiles.moved(model)
  }
  await landed()
  const words = writer.take()
  // TELEPORT is 9 words, FLAGS 3: one of each a frame, no REMOVE, no SOFT.
  assert.equal(words.length, 5 * 12, 'a teleport and its flags a frame, nothing else')
  for (let at = 0; at < words.length; at += 12)
    assert.deepEqual(
      [...words.subarray(at, at + 2), ...words.subarray(at + 9, at + 12)],
      [...[OP.teleport, index], ...[OP.flags, index, 0]],
    )
  assert.deepEqual([...new Float32Array(words.buffer, 50 * 4, 3)], [5, 2, 0], 'where it now is')
  assert.equal(tiles.modelOf(id), model, 'the same body')
  assert.equal(bodies.count.softVertices, 9)
  assert.equal(fetched.filter((f) => f === 'cloth.bin').length, 1, 'its settings fetched once')
})

test('a model moved every frame carries its cooked cloth making nothing', async () => {
  const { model, writer, tiles } = await opened()
  writer.take()
  model.position.set(1, 0, 0)
  model.updateMatrixWorld(true)
  tiles.moved(model)
  const words = writer.take()
  assert.deepEqual([words[0], words[9]], [OP.teleport, OP.flags], 'carried, its flags written')
  // Its writer's flush of the same words taken off: a copy in a buffer of their own a frame.
  const index = words[1],
    at = Float64Array.from(new Float32Array(words.buffer, 8, 3)),
    turn = Float64Array.from(new Float32Array(words.buffer, 20, 4))
  const flush = grown(() => {
    writer.teleport(index, at, turn)
    writer.flags(index, 0)
    writer.take()
  })
  const moved = grown(() => {
    tiles.moved(model)
    writer.take()
  })
  assert.ok(moved - flush < SAMPLES, `a move: ${moved - flush} bytes over ${SAMPLES} moves`)
})

test('a model rescaled has its cooked cloth released and refused by name, once; made again once back at its scale', async () => {
  const { model, writer, bodies, tiles, errors, fetched } = await opened()
  const id = writer.take()[1],
    index = id & BODY_INDEX
  model.scale.setScalar(2)
  model.updateMatrixWorld(true)
  tiles.moved(model)
  tiles.moved(model)
  await landed()
  assert.deepEqual(codes(errors), ['PHYSICS_FAILED'])
  assert.deepEqual([...writer.take()], [OP.remove, index], 'released, not teleported')
  assert.equal(bodies.count.softVertices, 0, 'no body left at the old scale')
  assert.equal(tiles.modelOf(id), null)
  model.scale.setScalar(1)
  model.updateMatrixWorld(true)
  tiles.moved(model)
  await landed()
  const again = writer.take()
  assert.equal(again[0], OP.soft, 'back at its scale, made again')
  // Its slot taken again, the id of the body that left there names nothing.
  assert.deepEqual([again[1] & BODY_INDEX, again[1] === id], [index, false])
  assert.deepEqual([tiles.modelOf(id), tiles.modelOf(again[1])], [null, model])
  assert.equal(bodies.count.softVertices, 9)
  assert.equal(fetched.filter((f) => f === 'cloth.bin').length, 1, 'from the settings it holds')
  assert.deepEqual(codes(errors), ['PHYSICS_FAILED'])
})

test('a cooked cloth takes the flags a page-built one does, its model’s visibility its own', async () => {
  const { model, writer, bodies } = await opened()
  writer.take()
  const softs = createCookedSoftBodies(cookedParts(writer, bodies))
  model.visible = false
  softs.open(model, [cookedCloth(1)], new AbortController().signal)
  await landed()
  const made = writer.take()
  const index = made[1] & BODY_INDEX
  assert.equal(made[0], OP.soft)
  assert.deepEqual([...made.subarray(-3)], [OP.flags, index, FLAG.hidden], 'made hidden')
  model.visible = true
  softs.moved(model)
  assert.deepEqual([...writer.take().subarray(-3)], [OP.flags, index, 0], 'shown again')
})

test('a cooked soft body past the budget, or its model scaled from its cook, is refused by name', async () => {
  const over = await opened(8)
  assert.deepEqual(codes(over.errors), ['PHYSICS_BUDGET'])
  assert.equal(over.writer.length, 0)
  const scaled = await opened(undefined, 2)
  assert.deepEqual(codes(scaled.errors), ['PHYSICS_FAILED'])
  assert.equal(scaled.bodies.count.softVertices, 0)
  scaled.model.scale.setScalar(1)
  scaled.model.updateMatrixWorld(true)
  scaled.tiles.moved(scaled.model)
  await landed()
  assert.equal(scaled.bodies.count.softVertices, 9, 'placed back at its scale, it is made')
})

test('a cooked cloth lives with the cells that draw its node: made when one is placed, let go of when it leaves', async () => {
  const bytes = await golden()
  const fetched = stubFetch(cooked([], [], [cookedCloth(bytes.length)]), bytes)
  const { tiles, scene, model, writer, bodies, errors } = modelStreamer()
  const cells = cellsOf(model, [0])
  tiles.scan(scene)
  await landed()
  assert.deepEqual([bodies.count.softVertices, writer.length], [0, 0], 'its cell is not placed')
  cells.place(0)
  tiles.update([0, 0, 0], 100)
  await landed()
  const made = writer.take()
  assert.deepEqual([made[0], bodies.count.softVertices], [OP.soft, 9], 'made with its cell')
  tiles.update([0, 0, 0], 100)
  await landed()
  assert.equal(writer.length, 0, 'a look with nothing moved asks nothing')
  cells.leave(0)
  tiles.update([0, 0, 0], 100)
  assert.deepEqual([...writer.take()], [OP.remove, made[1] & BODY_INDEX], 'let go with its cell')
  assert.deepEqual([bodies.count.softVertices, tiles.modelOf(made[1])], [0, null])
  cells.place(0)
  tiles.update([0, 0, 0], 100)
  await landed()
  assert.deepEqual([writer.take()[0], bodies.count.softVertices], [OP.soft, 9], 'made again')
  assert.equal(reads(fetched, 'cloth.bin'), 1, 'from the settings it holds')
  assert.deepEqual(codes(errors), [])
})

test('a cooked cloth its cell left before its settings landed is never made', async () => {
  const bytes = await golden()
  stubFetch(cooked([], [], [cookedCloth(bytes.length)]), bytes)
  const { model, writer, bodies } = modelStreamer()
  const cells = cellsOf(model, [0])
  const softs = createCookedSoftBodies(cookedParts(writer, bodies))
  cells.place(0)
  softs.open(model, [cookedCloth(bytes.length)], new AbortController().signal)
  cells.leave(0)
  softs.stream(model)
  await landed()
  assert.deepEqual([bodies.count.softVertices, writer.length], [0, 0])
})
