// A cell merged again and again under its budget (`remerge.fixture.ts`) — one of its meshes moved
// to and fro — lays its geometry pool out at each join in the buffer it holds: the pages a merge
// brings take the homes the merge it replaced let go, within the room the budget gives the pool
// (`geometryRoomBytes`), so no buffer is made, no probe asked, nothing copied, once the first cycle
// grew the buffer to both. Where the buffer was held to the homes' span, a merge of fewer bytes
// shrank it and the next grew it back: a buffer probed, made and copied whole at every join.
import test from 'node:test'
import assert from 'node:assert/strict'
import { remergingCell } from './remerge.fixture.ts'

/** The moves to and fro, each merging the cell again twice. */
const CYCLES = 5

test('a cell merged again and again under its budget makes no pool buffer and asks no probe', async (t) => {
  const cell = await remergingCell(t)
  await cell.cycle()
  const first = cell.counts()
  for (let cycle = 1; cycle < CYCLES; cycle++) {
    await cell.cycle()
    const now = cell.counts()
    assert.ok(now.joins >= first.joins + 2 * cycle, `cycle ${cycle}: merged again twice`)
    assert.deepEqual(
      [now.pools, now.probes],
      [first.pools, first.probes],
      `cycle ${cycle}: no buffer made, no probe asked`,
    )
  }
  assert.deepEqual([cell.world.said.refused, cell.world.said.failed], [[], []], 'nothing refused')
})
