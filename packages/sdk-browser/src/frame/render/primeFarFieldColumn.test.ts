// A table's column of sources replaced by another of other content, by the one writer of a table's
// column (`seatSourceColumn`): the primed draw's far-field set read after it is the walk of every
// root's (`oracle`), the new column read.
import test from 'node:test'
import assert from 'node:assert/strict'
import { seatSourceColumn } from '../../placement/rows/rows.ts'
import { readAgainst, worldOf } from './primeFarFieldWriters.fixture.ts'

test('a table given another column (`seatSourceColumn`) is read: the rows’ moves', () => {
  const world = worldOf(15),
    { rows } = world.model,
    column = rows.sources!.slice()
  // A copy of its column, one case changed, given whole.
  column[2] = world.meshes[0]
  const before = readAgainst(world, 'given, before')
  seatSourceColumn(rows, column)
  const after = readAgainst(world, 'given, after', before)
  assert.equal(after.got.count, before.got.count + 1, 'its far-field mesh read at its row')
})
