// An owner that moves an instance row names its placement beside the write of its world: the next
// image sends that world alone, and the cut's placement tree fits the group of the pose it moved.
import test from 'node:test'
import assert from 'node:assert/strict'
import { twoRows } from './twoRows.fixture.ts'
import { updateWebgpuPlacements } from '../webgpuPlacements.ts'

test('a row its owner moves names its placement to the next upload', () => {
  const { rows, rt, moveRow } = twoRows()
  moveRow(25)
  updateWebgpuPlacements(rt, rows, 1, 1)
  assert.deepEqual([...rt.run.movedWorlds.take()], [1], 'its world alone goes up')
})
