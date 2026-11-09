// The world DAG's pose rows of a model's copies (`modelInstanceRows.ts`): one per copy, at the
// copy's world itself, drawn while the copy is; parked with the copies' other rows.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4 } from '../../../../../sdk-core/src/world/math/matrix4.ts'
import { createPlacementRows, writePlacementRow } from '../../../placement/rows/rows.ts'
import { loadedModel, meshLinks } from './models.fixture.ts'
import { ModelInstances } from './modelInstances.ts'
import { parkInstanceRows, writeInstanceRows } from './modelInstanceRows.ts'

/** The world DAG's poses of a record of `capacity` rows, written as `models.ts` writes them. */
function worldPoses(capacity: number) {
  const rows = createPlacementRows(capacity)
  const write = (row: number, world: Float64Array | null, shown: boolean) =>
    writePlacementRow(rows, row, world, shown, 0)
  return { rows, write }
}

test('each copy poses the world DAG at its own world, drawn while among the count', () => {
  const { loaded } = loadedModel(meshLinks(1))
  const grass = new ModelInstances(loaded, 3)
  grass.setMatrixAt(2, new Matrix4().makeTranslation(7, 0, 0))
  grass.position.set(0, 1, 0)
  grass.updateMatrixWorld(true)
  grass.count = 2
  const world = worldPoses(4)
  const draws = { rowed: [], world }
  writeInstanceRows(draws, grass, true, () => true, 0, 2)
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
