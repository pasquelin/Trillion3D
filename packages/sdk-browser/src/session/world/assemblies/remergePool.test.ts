// A cell merged again and again (`remerge.fixture.ts`) — a city page's signal switching its lit lens —
// joins the session at each merge and lets go of the resource it replaced: the geometry pool holds
// the bytes of the cell's first cycle at every cycle after, as does the catalogue's shape the pool is
// drawn for — its homes and its root grains. Where a resource let go kept its pages' homes and root
// grains, each merge grew the pool by the cell's pages for good: the page's pool reached 766 MiB, laid
// out anew and copied whole at each switch.
import test from 'node:test'
import assert from 'node:assert/strict'
import { remergingCell } from './remerge.fixture.ts'

/** The hides and shows of the lens, each merging the cell again twice. */
const CYCLES = 5

test('a cell merged again and again holds the pool and its catalogue at its first cycle’s bytes', async (t) => {
  const cell = await remergingCell(t)
  await cell.cycle()
  const first = cell.counts()
  for (let cycle = 1; cycle < CYCLES; cycle++) {
    await cell.cycle()
    const now = cell.counts()
    assert.deepEqual(
      [now.poolBytes, now.homeBytes, now.rootPages],
      [first.poolBytes, first.homeBytes, first.rootPages],
      `cycle ${cycle}: pool, homes and root grains as at the first`,
    )
  }
  assert.deepEqual([cell.world.said.refused, cell.world.said.failed], [[], []], 'nothing refused')
})
