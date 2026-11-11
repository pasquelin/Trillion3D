// The world DAG's pose rows of a model's copies (`modelInstanceRows.ts`): one per copy, at the
// copy's world itself, drawn while the copy is; parked with the copies' other rows. A write visits
// the copies that may be drawn alone, never the capacity, and links them where the session composes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4 } from '../../../../../sdk-core/src/world/math/matrix4.ts'
import { createPlacementRows, writePlacementRow } from '../../../placement/rows/rows.ts'
import type { PlacementLink } from '../../../placement/compose/gpuCompose.ts'
import { loadedModel, meshLinks } from './models.fixture.ts'
import { ModelInstances } from './modelInstances.ts'
import { instanceRowsWriter, parkInstanceRows } from './modelInstanceRows.ts'

/** The world DAG's poses of a record of `capacity` rows, written as `models.ts` writes them. */
function worldPoses(capacity: number) {
  const rows = createPlacementRows(capacity)
  const write = (row: number, world: Float64Array | null, shown: boolean, matrices = true) =>
    writePlacementRow(rows, row, matrices ? world : null, shown, 0)
  return { rows, write }
}

/** `capacity` copies of a model of one mesh, the object 1 up, as one world's poses write them. */
function copies(capacity: number) {
  const { loaded } = loadedModel(meshLinks(1))
  const grass = new ModelInstances(loaded, capacity)
  grass.position.set(0, 1, 0)
  grass.updateMatrixWorld(true)
  const world = worldPoses(capacity + 1)
  const draws = { rowed: [], world }
  const writer = (links?: PlacementLink[]) =>
    instanceRowsWriter(draws, grass, true, () => true, 1, links)
  return { grass, world, draws, writer }
}

test('each copy poses the world DAG at its own world, drawn while among the count', () => {
  const { grass, world, draws, writer } = copies(3)
  grass.setMatrixAt(2, new Matrix4().makeTranslation(7, 0, 0))
  assert.equal(writer()(0, 2), 2, 'every copy drawn, written')
  grass.count = 2
  // The copy the count leaves, as its change tells it.
  writer()(2, 2)
  const at = (row: number) => [world.rows.matrices[16 * row + 12], world.rows.live[row]]
  assert.deepEqual(
    [at(1), at(2), at(3)],
    [
      [0, 1],
      [0, 1],
      [7, 0],
    ],
  )
  assert.equal(world.rows.matrices[16 * 3 + 13], 1, 'the object’s world times the copy’s')
  parkInstanceRows(draws, grass)
  assert.deepEqual([...world.rows.live.subarray(1, 4)], [0, 0, 0], 'parked with the copies')
})

test('a write of every copy visits those that may be drawn alone, never the capacity', () => {
  const { grass, world, writer } = copies(1000)
  grass.count = 10
  assert.equal(writer()(0, 999), 9, 'the count drawn')
  assert.equal(world.rows.live[11], 0, 'a copy past it never written')
  grass.count = 5
  // Before the count's run is written, every copy is written again: those it left parked with it.
  assert.equal(writer()(0, 999), 9, 'the copies drawn when last written, parked')
  assert.deepEqual([...world.rows.live.subarray(5, 11)], [1, 0, 0, 0, 0, 0])
  assert.equal(writer()(0, 999), 4, 'then the count alone')
  assert.ok(writer()(800, 900) < 800, 'copies past it are none to write')
})

test('linked, each copy is one link a mesh and one of its pose, its matrix the session’s', () => {
  const { grass, world, writer } = copies(3)
  grass.setMatrixAt(1, new Matrix4().makeTranslation(4, 0, 0))
  const links: PlacementLink[] = []
  assert.equal(writer(links)(0, 2), 2)
  assert.deepEqual(
    links.map(({ index, local }) => [index, local[12]]),
    [
      [1, 0],
      [2, 4],
      [3, 0],
    ],
    'the pose of each copy at its own matrix',
  )
  assert.equal(world.rows.matrices[16 * 2 + 12], 0, 'no matrix written: the session composes it')
  assert.deepEqual([...world.rows.live.subarray(1, 4)], [1, 1, 1], 'its flags written')
})
