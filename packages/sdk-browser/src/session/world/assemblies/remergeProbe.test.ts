// A cell merged again and again (`remerge.fixture.ts`) — a city page's signal switching its lit lens —
// joins the session at each merge, on a device that answers its scopes two frames late: the geometry
// pool laid out for each join makes at most one buffer, and a probe of the device's room never
// outlives the frame it is asked in. Where each join probed the whole pool at its slots' bytes and
// let the probe go only once the device answered, a page's frames were drawn beside a probe of
// 1.26 GB, live at their end.
import test from 'node:test'
import assert from 'node:assert/strict'
import { remergingCell } from './remerge.fixture.ts'

/** The hides and shows of the lens, each merging the cell again twice. */
const CYCLES = 5

test('a cell merged again and again makes at most one pool a join and no probe outlives a frame', async (t) => {
  const cell = await remergingCell(t, true)
  const opened = cell.counts()
  for (let cycle = 0; cycle < CYCLES; cycle++) await cell.cycle()
  const { joins, pools } = cell.counts()
  assert.ok(joins - opened.joins >= 2 * CYCLES, `${joins - opened.joins} joins: each merge joined`)
  assert.ok(
    pools - opened.pools <= joins - opened.joins,
    `${pools - opened.pools} pools made for ${joins - opened.joins} joins`,
  )
  assert.equal(cell.probesAlive(), 0, 'no probe alive once a frame was drawn')
  assert.deepEqual([cell.world.said.refused, cell.world.said.failed], [[], []], 'nothing refused')
})
