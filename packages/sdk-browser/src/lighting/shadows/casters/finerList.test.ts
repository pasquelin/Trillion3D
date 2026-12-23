// The list that keeps to its room (`finerList.ts`): boxes apart, or joined by the cells of a widening grid.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createFinerList } from './finerList.ts'

const facts = { error: 1, radius: 1, moving: true, reach: false, byZone: true }

test('a box past the grid of the zones widens them, and one that is not finite ends the search', () => {
  const list = createFinerList(8)
  const at = (x: number) => list.enter(Float64Array.of(x, 0, 0, x + 1, 1, 1), facts)
  for (const x of [0, 1e6, 1e6 + 1, Infinity]) at(x)
  assert.equal(list.count(), 3)
  assert.deepEqual([list.read(0).max[0], list.read(1).min[0]], [1, 1e6], 'the far ones apart')
})

test('a box says whether its zone is new or wider', () => {
  const list = createFinerList(8)
  const at = (x: number, wide = 1) => list.enter(Float64Array.of(x, 0, 0, x + wide, 1, 1), facts)
  assert.deepEqual([at(0, 4), at(1), at(0.5, 4), at(100)], [true, false, true, true])
})
