// A terrain's grass at the end of what it grows: a variety whose model is copied no more is told
// once by name and left out, the rest growing on, no frame throwing — any other throw thrown on, no
// variety told left out —; a new density, a drop and a dispose let every copy go at once, those
// standing and the outgrown ones waiting, each destroyed once, copies the page destroyed itself
// never again and never counted — their piece grown again made anew, never written into them, the
// outgrown ones waiting for them let go at once —; a variety of no reach or no density has no
// piece.
import test from 'node:test'
import assert from 'node:assert/strict'
import { loadedModel, meshLinks } from '../../../session/world/models/models.fixture.ts'
import type { ModelInstances } from '../../../session/world/models/modelInstances.ts'
import { fieldDensity } from './grassField.ts'
import { TerrainGrass } from './grassCode.ts'
import { narrow, settle, shortGrass } from './grassField.fixture.ts'
import { createMeadowPushers } from './blades/pushersApi.ts'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'

test('a variety whose model is copied no more is told once and left out, its copies let go; the rest grows', () => {
  // Its one cell still to read: copied, until it is found to stream by cells.
  const streamed = loadedModel(meshLinks(1), { partitions: [{}] }).loaded
  streamed.record.cell = { page: { url: 'cell.bin', bytes: 1, sha256: '' } }
  const gone = loadedModel(meshLinks(1)).loaded,
    kept = loadedModel(meshLinks(1)).loaded
  const { node, step, field, leftOut, paint } = narrow(undefined, [
    shortGrass(streamed),
    shortGrass(gone),
    shortGrass(kept),
  ])
  // The nearest first: the first variety's piece under the eye, a search and seventeen steps.
  for (let frame = 0; frame < 18; frame++) step()
  assert.equal(node.children.length, 1)
  streamed.record.cell = { streams: 'its objects lie in 2 cells' }
  gone.destroy()
  settle(step)
  assert.deepEqual(
    leftOut.map(([variety]) => variety),
    [1, 0],
    'each told once, when a piece of it is placed',
  )
  assert.equal(leftOut[0]![1], 'its model was destroyed')
  assert.match(leftOut[1]![1], /streams by cells/)
  assert.deepEqual(field.leftOut, [true, true, false])
  const copies = node.children as ModelInstances[]
  assert.equal(copies.length, 2, 'the third grown on both components, the first’s let go')
  assert.ok(copies.every((one) => one.record === kept.record))
  // The first component written again: its pieces wanted again, those left out never.
  paint(1)
  settle(step)
  assert.equal(leftOut.length, 2, 'told once')
  assert.equal(node.children.length, 2)
})

test('a throw other than the refusal of copies leaves no variety out: it is thrown on as it is', () => {
  // Its one cell still to read: copied while it is.
  const model = loadedModel(meshLinks(1), { partitions: [{}] }).loaded
  model.record.cell = { page: { url: 'cell.bin', bytes: 1, sha256: '' } }
  const { step, leftOut } = narrow(undefined, [shortGrass(model)])
  // A defect met as its copies are made, no model copied no more.
  Object.defineProperty(model.record, 'cell', {
    get: () => {
      throw new TypeError('a defect')
    },
  })
  assert.throws(() => settle(step), TypeError)
  assert.deepEqual(leftOut, [], 'no variety told left out')
})

test('copies the page destroyed itself are let go with their piece, never destroyed again', () => {
  const model = loadedModel(meshLinks(1)).loaded
  const { node, step, frame, paint, leftOut } = narrow(undefined, [shortGrass(model)])
  /** The first copies under the field's node, reached and destroyed by the page. */
  const destroyFirst = () => (node.children[0] as ModelInstances).destroy()
  settle(step)
  destroyFirst()
  // Every eye past the discard band: each piece let go, the one the page destroyed among them.
  frame([500, 1, 8])
  settle(step)
  assert.equal(node.children.length, 0)
  // Grown again, the page destroys one, then the model: the variety left out, every piece let go.
  frame([8, 1, 8])
  settle(step)
  destroyFirst()
  model.destroy()
  paint(1)
  settle(step)
  assert.deepEqual([node.children.length, leftOut.length], [0, 1])
})

test('copies the page destroyed itself are made anew when their piece grows again, never written', () => {
  const { node, step, paint } = narrow()
  settle(step)
  // The first component's copies, the nearest grown, destroyed by the page; then it is written.
  const nearest = node.children[0] as ModelInstances
  nearest.destroy()
  paint(1)
  settle(step)
  const copies = node.children as ModelInstances[]
  assert.equal(copies.length, 2, 'its piece grown again beside the other')
  assert.deepEqual(
    copies.map((one) => [one._alive, one.count]),
    [
      [true, 64],
      [true, 64],
    ],
  )
})

test('copies the page destroyed itself are not counted among the copies grown', () => {
  const { field, node, step } = narrow()
  const grass = new TerrainGrass(
    field,
    () => {},
    () => {},
    createMeadowPushers(),
  )
  settle(step)
  assert.equal(grass.instanceCount, 128, 'two components of 64')
  // The nearest copies destroyed by the page; no frame yet, their piece still standing.
  ;(node.children[0] as ModelInstances).destroy()
  assert.deepEqual([field.standing.length, grass.instanceCount], [2, 64], 'the other’s alone')
})

/** A narrow field whose first piece, outgrown, waits for its successor, which no image draws yet;
 *  every copy it ever hung under its node, gathered after each frame. */
function waiting() {
  const shown = new Set<ModelInstances>()
  const grass = narrow((copies) => shown.has(copies))
  const made = new Set<ModelInstances>()
  const frame = () => {
    const done = grass.step()
    for (const copies of grass.node.children) made.add(copies as ModelInstances)
    return done
  }
  grass.paint(0.3)
  settle(frame)
  for (const copies of made) shown.add(copies)
  grass.paint(1)
  while (grass.field.leaving.length === 0) frame()
  return { ...grass, made, frame }
}

test('disposed, its grass lets every copy go once — those standing and those waiting —; again, nothing', () => {
  const { field, node, made } = waiting()
  let stops = 0
  const pushers = createMeadowPushers()
  const grass = new TerrainGrass(
    field,
    () => stops++,
    () => {},
    pushers,
  )
  const pusher = new Object3D()
  grass.addPusher(pusher, { radius: 0.5 })
  assert.equal(grass._pushers.count, 1)
  // Each copy destroyed once: a second would be refused (`STALE_SCENE_NODE`).
  grass.dispose()
  assert.equal(made.size, 3)
  assert.ok(
    [...made].every((copies) => !copies._alive),
    'every copy it made',
  )
  assert.equal(node._alive, false, 'its node with them')
  assert.deepEqual(
    [field.standing.length, field.leaving.length, stops, grass.instanceCount],
    [0, 0, 1, 0],
  )
  assert.equal(pushers.count, 0, 'its page pushers let go')
  assert.throws(() => grass.addPusher(pusher, { radius: 0.5 }), /INVALID_GRASS|disposed/)
  assert.equal(grass.removePusher(pusher), false)
  grass.dispose()
  assert.equal(stops, 1, 'a second dispose does nothing')
})

test('a new density lets the waiting copies go at once with the standing ones, then grows anew', () => {
  const { field, node, made, frame } = waiting()
  const before = [...made]
  fieldDensity(field, 0.25)
  assert.ok(
    before.every((copies) => !copies._alive),
    'standing or waiting, none drawn beside the new',
  )
  assert.deepEqual([node.children.length, field.standing.length, field.leaving.length], [0, 0, 0])
  settle(frame)
  // A quarter of the density: 16 copies a component.
  assert.deepEqual(
    (node.children as ModelInstances[]).map((copies) => copies.count),
    [16, 16],
  )
})

test('outgrown copies whose successors the page destroyed itself are let go at the next frame, never waited for', () => {
  const { field, frame } = waiting()
  const [{ piece, copies: old }] = field.leaving
  piece.grown!.destroy()
  frame()
  assert.deepEqual([old._alive, field.leaving.length], [false, 0], 'no frame of 120 waited')
})

test('a variety of no end cull distance or no density has no piece, and grows nothing', () => {
  const { field, node, step } = narrow(undefined, [
    { ...shortGrass(), endCullDistance: 0 },
    { ...shortGrass(), density: 0 },
  ])
  assert.equal(field.pieces.length, 0)
  settle(step)
  assert.equal(node.children.length, 0)
})
