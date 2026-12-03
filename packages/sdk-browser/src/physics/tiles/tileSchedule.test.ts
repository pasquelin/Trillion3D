import test from 'node:test'
import assert from 'node:assert/strict'
import { placedOf, type Model, type Placed } from './tilePlace.ts'
import { cellsOf, compiledModel, cooked, place, tile } from './tiles.fixture.ts'
import { repeated } from './tileShapes.fixture.ts'
import { scheduled, session } from './tileSchedule.fixture.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'

test('an update counts the bytes of the tiles it gives a body alone', () => {
  const file = cooked([{ kind: 'mesh', tiles: [tile(0), tile(10), tile(20)] }], [place(0)])
  const { schedule, tiles } = scheduled(file)
  // Room for every tile's bytes, one body.
  schedule.admit(100, 1)
  const counted = [...tiles].map((shape) => shape.counted === shape.seen)
  assert.deepEqual(counted, [true, false, false], 'the nearest tile’s bytes alone')
})

test('a model’s placements of one tile hold its shape once, by their count', () => {
  const { tiles, calls, opening } = scheduled(repeated(1000))
  assert.deepEqual([calls.hold, tiles.size, opening.placed.length], [1, 1, 1000])
  assert.equal([...tiles][0].holders, 1000)
})

test('the placements of a refused tile leave their opening once, every one of them', () => {
  const { tiles, calls, opening, want } = scheduled(repeated(100))
  for (const shape of tiles) shape.refused = true
  want()
  want()
  assert.deepEqual([opening.placed.length, calls.removed], [0, 100])
})

test('an update that throws leaves no placement of it to the next', () => {
  const { schedule, tiles, calls, want } = scheduled(repeated(3))
  for (const shape of tiles) shape.handle = 0
  // It throws at the second placement, the first one listed.
  calls.throwAt = 2
  assert.throws(want)
  want()
  schedule.admit(100, 10)
  schedule.start()
  assert.equal(calls.built.length, 3, 'each placement built once')
})

test('a model file that throws as its placements are read holds none of its tiles', () => {
  const { shapes, calls, model } = session()
  // The second placement has no pose.
  const file = cooked([{ kind: 'mesh', tiles: [tile()] }], [place(0), { node: 1, collider: 0 }])
  assert.throws(() => placedOf(model, file as never, shapes))
  const url = 'https://cache.test/model/t0.bin'
  // Nothing held by the file; held anew, by one alone.
  assert.deepEqual([calls.hold, shapes.hold('tile', url, 2, {}).holders], [0, 1])
})

test('a schedule whose models all left names none of their placements or tiles', () => {
  const { schedule, opening, tiles, remove } = scheduled(repeated(10))
  for (const shape of tiles) shape.handle = 0
  schedule.admit(100, 10)
  assert.ok(schedule.listed > 0)
  opening.placed.forEach(remove)
  schedule.trim()
  assert.equal(schedule.listed, 0)
})

/** The tile shapes of a model whose `count` tiles a schedule sorted, held by weak references
 *  alone once the model left — its placements out, its opening dropped, the lists trimmed —, and
 *  the schedule. */
function leftAfter(count: number) {
  const tiles = Array.from({ length: count }, (_, i) => tile(i))
  const { schedule, opening, remove } = scheduled(cooked([{ kind: 'mesh', tiles }], [place(0)]))
  const shapes = opening.placed.map((p) => new WeakRef(p.shape))
  opening.placed.forEach(remove)
  opening.placed.length = 0
  schedule.trim()
  return { schedule, shapes }
}

test('a schedule whose models all left keeps none of their tiles, past a sort of more than a run', async () => {
  // 16 tiles sort by insertion alone; 17 and more merge through the schedule's kept scratch.
  for (const count of [3, 40]) {
    const { schedule, shapes } = leftAfter(count)
    assert.equal(schedule.listed, 0, `${count} tiles: no list names them`)
    const gone = () => shapes.every((shape) => !shape.deref())
    assert.ok(await collectUntil(gone), `${count} tiles: every shape collected`)
  }
})

test('a tile never restored that a model still holds names no placement of the model gone', () => {
  const { schedule, opening, tiles, remove, shapes, model } = scheduled(repeated(10))
  const twin = compiledModel()
  twin.position.set(0, 0, 5)
  twin.updateMatrixWorld(true)
  const other = { placed: placedOf(twin, repeated(10) as never, shapes) }
  const both = new Map<Model, { placed: Placed[] }>([
    [model, opening],
    [twin, other],
  ])
  schedule.want(both, [0, 0, 0], 100)
  schedule.admit(100, 20)
  const [shape] = tiles
  assert.equal(shape.waiting.length, 20, 'both models’ placements wait for it')
  opening.placed.forEach(remove)
  schedule.trim()
  assert.ok(shape.holders > 0 && shape.handle < 0, 'held by the twin, never restored')
  assert.deepEqual([shape.waiting.length, shape.waiting.every((p) => p.model === twin)], [10, true])
})

test('a placement lives with the cells that draw its node: none is wanted while they are not placed', () => {
  const { schedule, tiles, calls, want, model } = scheduled(repeated(3))
  // A cell draws node 1; the core draws the others.
  const cells = cellsOf(model, [1])
  for (const shape of tiles) shape.handle = 0
  const built = () => [...new Set(calls.built.map((p) => p.instance.node))].sort()
  want()
  schedule.admit(100, 10)
  schedule.start()
  assert.deepEqual(built(), [0, 2], 'node 1’s cell is not placed')
  cells.place(1)
  want()
  schedule.admit(100, 10)
  schedule.start()
  assert.deepEqual(built(), [0, 1, 2], 'its cell placed, its placement is wanted')
})

test('a placement a declared body holds keeps the nearness it had: the waiting order stands', () => {
  const { opening, want } = scheduled(repeated(3), (node) => node === 1)
  const held = opening.placed.filter((p) => p.instance.node === 1)
  for (const p of held) p.near = 1234.5
  want()
  assert.ok(held.length > 0)
  for (const p of held) assert.equal(p.near, 1234.5, 'not written by the update that evicts it')
  for (const p of opening.placed) if (p.instance.node !== 1) assert.notEqual(p.near, 1234.5)
})
