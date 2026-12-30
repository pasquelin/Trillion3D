// The meshes a reference's rays meet in a cell come in the order of their records (`msdfOrderCells`, #1573), whatever order the draw's
// fragments and the compaction's threads left them in: a ray's march is cut at the hits of the meshes before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { MESH_GRID_ORDER_ENTRY, MESH_GRID_ORDER_WGSL } from './gridOrder.ts'
import { CELL_WORDS } from './layout.ts'

/** The lists of `runs`, a cell each, once ordered in room for `room` meshes. */
function ordered(runs: number[][], room = 16) {
  const listsAt = runs.length * CELL_WORDS
  const lists = runs.flat().slice(0, room)
  let start = 0
  const heads = runs.flatMap((run) => [run.length, (start += run.length) - run.length])
  const cells = Uint32Array.from([...heads, ...lists])
  const kit = shaderRun<Record<string, (id: number[]) => void>>(
    MESH_GRID_ORDER_WGSL,
    [MESH_GRID_ORDER_ENTRY],
    { cells, msdf: { limits: [room, runs.length, 0, 0] } },
  )
  for (let cell = 0; cell < 64; cell++) kit[MESH_GRID_ORDER_ENTRY]!([cell, 0, 0])
  assert.deepEqual([...cells.subarray(0, listsAt)], heads, 'the runs stay where they are')
  return [...cells.subarray(listsAt)]
}

test('each cell lists its meshes in the order of their records, whatever order they were left in', () => {
  const sorted = [1, 4, 7, 2, 0, 3, 5, 9]
  assert.deepEqual(ordered([[7, 1, 4], [], [2], [9, 5, 3, 0]]), sorted)
  assert.deepEqual(ordered([[4, 7, 1], [], [2], [0, 9, 3, 5]]), sorted)
})

test('a run past the room of the lists is ordered as far as it was written', () => {
  assert.deepEqual(ordered([[3, 2], [9, 8, 7], [6]], 4), [2, 3, 8, 9])
})
