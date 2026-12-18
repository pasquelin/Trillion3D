// The distance from the eyes to a cell (`reach.ts`): to its box, on the ground, the nearest of its
// boxes, written into a record at the place asked.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sourcesDistance } from './reach.ts'

test('the distance to a cell is the distance to its box', () => {
  // Written into a record (`sourcesDistance`), at the place asked, the others left.
  const out = new Float64Array([7, -1, 7])
  const distance = (bounds: number[], eye: number[]) => (
    sourcesDistance(out, 1, bounds, eye),
    out[1]
  )
  assert.equal(distance([0, 0, 0, 1, 1, 1], [0.5, 0.5, 0.5]), 0, 'inside')
  // In 2D, glTF's up dropped: a grid's range is a ground distance, a height never unloads a cell.
  assert.equal(distance([0, 0, 0, 1, 1, 1], [4, 50, 5]), 5)
  // A cell under two parents is as near as its nearest box, never the box around both.
  const split = [0, 0, 0, 1, 1, 1, 100, 0, 0, 101, 1, 1]
  assert.equal(distance(split, [50, 0.5, 0.5]), 49)
  assert.deepEqual([out[0], out[2]], [7, 7], 'the record written at its place alone')
})
