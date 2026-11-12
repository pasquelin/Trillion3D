// A terrain's grass at the end of what it grows: a variety whose model is copied no more is told
// once by name and left out, the rest growing on, no frame throwing; a new density, a drop and a
// dispose let every copy go at once, those standing and the outgrown ones waiting, each destroyed
// once; a variety of no reach or no density has no piece.
import test from 'node:test'
import assert from 'node:assert/strict'
import { loadedModel, meshLinks } from '../../session/world/models/models.fixture.ts'
import type { ModelInstances } from '../../session/world/models/modelInstances.ts'
import { fieldDensity } from './grassField.ts'
import { TerrainGrass } from './grassCode.ts'
import { narrow, settle, shortGrass } from './grassField.fixture.ts'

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
  const grass = new TerrainGrass(field, () => stops++)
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

test('a variety of no end cull distance or no density has no piece, and grows nothing', () => {
  const { field, node, step } = narrow(undefined, [
    { ...shortGrass(), endCullDistance: 0 },
    { ...shortGrass(), density: 0 },
  ])
  assert.equal(field.pieces.length, 0)
  settle(step)
  assert.equal(node.children.length, 0)
})
