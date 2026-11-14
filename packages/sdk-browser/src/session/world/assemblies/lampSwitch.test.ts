// Lenses switched in merged cells (`remerge.fixture.ts`, `lampCells`) — a city page's signals, a lit
// lens hidden and another shown — are written in place: a lens its cell merged stands apart from it
// as merged still (`keepsMerge`), the merged mesh giving way to its placements till it is back
// (`backInPlace`), and a lens the cell never merged draws itself beside it. No cell is undone, none
// merged again, nothing joins the session; every lens draws as it is shown, the hidden ones by
// nothing — not by a merged mesh holding their triangles —, and each merged mesh is drawn again once
// every lens it merged is back. Where a hide or a show undid the cell and merged it again once quiet,
// each switch merged two cells, uploaded them and moved their pages' homes, a lamp off screen alike.
import test from 'node:test'
import assert from 'node:assert/strict'
import { HEADS, lampCells } from './remerge.fixture.ts'

test('lenses switched one at a time in merged cells undo no cell and merge nothing, each drawn as shown', async (t) => {
  const lamps = await lampCells(t)
  const first = lamps.counts()
  assert.deepEqual(lamps.mergedLive(), [true, true], 'both cells merged, their meshes drawn')
  const held = (what: string) => {
    const now = lamps.counts()
    assert.deepEqual(
      [now.joins, now.sources, now.pools, now.probes],
      [first.joins, first.sources, first.pools, first.probes],
      `${what}: no cell undone, none merged, nothing joined`,
    )
  }
  for (const round of ['switched', 'switched back']) {
    for (let k = 0; k < HEADS; k++) {
      await lamps.switchHead(k)
      held(`head ${k} ${round}`)
      const [red, green] = lamps.heads[k]
      const [lit, dark] = red.visible ? [red, green] : [green, red]
      assert.equal(lamps.world.draws(dark), false, `head ${k} ${round}: its dark lens hidden`)
      await lamps.until(() => lamps.world.draws(lit), `head ${k} ${round}: its lit lens drawn`)
      // A lens merged and hidden: no merged mesh draws its triangles.
      if (k < 2 && round === 'switched')
        assert.ok(lamps.mergedLive().includes(false), `head ${k}: its merged mesh gives way`)
    }
    if (round === 'switched')
      assert.deepEqual(lamps.mergedLive(), [false, false], 'every lens merged stands apart')
  }
  // Every lens back as merged: both merged meshes drawn again, nothing merged anew.
  await lamps.until(() => lamps.mergedLive().every(Boolean), 'both merged meshes drawn again')
  held('all back')
  assert.deepEqual([lamps.world.said.refused, lamps.world.said.failed], [[], []], 'nothing refused')
})
