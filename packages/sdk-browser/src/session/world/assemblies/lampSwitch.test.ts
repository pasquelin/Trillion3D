// Lenses switched over and over in merged cells (`remerge.fixture.ts`, `lampCells`) — a city page's
// signals, a lit lens hidden and another shown — keep changing: once its cell merged, a lens hidden
// or shown in place is volatile in it (`leftAside`, `placedAside`). The first round, its switches a
// frame apart within one quiet window, undoes each cell once and merges it again without them: the
// steady lenses drawn as one by the merged mesh, each switched lens by itself beside it. The rounds
// after change no cell: nothing is merged, nothing joins the session, no pool is made, and every
// lens draws as it is shown, the dark ones by nothing. Where a cell gave way while a lens it merged
// stood apart, the whole cell drew its placements one by one until every lens was back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { HEADS, lampCells } from './remerge.fixture.ts'

/** The heads switched over and over, the first half; the others stay lit as they were. */
const SWITCHED = HEADS / 2
/** The rounds switched once the cells are merged without their switched lenses. */
const ROUNDS = 3

test('lenses switched over and over are merged out of their cells once, then merge nothing', async (t) => {
  const lamps = await lampCells(t)
  assert.deepEqual(lamps.mergedLive(), [true, true], 'both cells merged, their meshes drawn')
  const round = async () => {
    for (let k = 0; k < SWITCHED; k++) await lamps.switchHead(k)
  }
  /** Each lit lens drawn, a switched one by itself, a steady one giving way to its merged mesh;
   *  each dark lens drawn by nothing. */
  const drawnAsShown = async (what: string) => {
    for (const [k, [red, green]] of lamps.heads.entries()) {
      const [lit, dark] = red.visible ? [red, green] : [green, red]
      assert.equal(lamps.world.draws(dark), false, `${what}: head ${k}'s dark lens hidden`)
      await lamps.until(() => lamps.world.draws(lit), `${what}: head ${k}'s lit lens drawn`)
      const merged = k >= SWITCHED
      assert.equal(lamps.givesWay(lit), merged, `${what}: head ${k}'s lit lens merged: ${merged}`)
    }
  }
  await round()
  await lamps.merged('both cells merged again without their switched lenses', 2)
  await lamps.until(() => lamps.mergedLive().every(Boolean), 'both merged meshes drawn again')
  const keys = lamps.mergedKeys().sort()
  assert.deepEqual(keys, ['assembly:3', 'assembly:4'], 'one merge begun for each cell, once')
  await drawnAsShown('merged without them')
  const after = lamps.counts()
  for (let k = 0; k < ROUNDS; k++) {
    await round()
    await lamps.settled(`round ${k + 2}`)
    const now = lamps.counts()
    assert.deepEqual(
      [now.joins, now.sources, now.pools, now.probes, lamps.mergedKeys().sort()],
      [after.joins, after.sources, after.pools, after.probes, keys],
      `round ${k + 2}: no cell undone, none merged, nothing joined`,
    )
    assert.deepEqual(lamps.mergedLive(), [true, true], `round ${k + 2}: both merged meshes drawn`)
    await drawnAsShown(`round ${k + 2}`)
  }
  assert.deepEqual([lamps.world.said.refused, lamps.world.said.failed], [[], []], 'nothing refused')
})
