import test from 'node:test'
import assert from 'node:assert/strict'
import { summaryOf } from '../../../../math/src/scalar/quantile.ts'
import { TILES, tiledGround } from './coplanar.fixture.ts'

/** The middle of 21 timings of 100 runs of each of `runs`, in milliseconds a run: their samples taken in turn, so that a load
 *  the machine takes on meanwhile weighs on each alike, and their comparison holds on a busy machine as on a calm one. */
function msPerRun(...runs: (() => void)[]) {
  const times = runs.map((): number[] => [])
  for (let sample = 0; sample < 21; sample++)
    runs.forEach((run, at) => {
      const start = performance.now()
      for (let i = 0; i < 100; i++) run()
      times[at].push((performance.now() - start) / 100)
    })
  return times.map((each) => summaryOf(each)!.p50)
}

test('ten thousand tiles on one ground: each one layer up, a sheet laid over them two, all laid out at once in well under a second; one placement and one move take well under a millisecond, and no longer than among a thousand', () => {
  const many = tiledGround(TILES),
    few = tiledGround(TILES / 10)
  assert.equal(many.layers.layerOf(0), 0)
  for (let r = 1; r <= TILES; r++) assert.equal(many.layers.layerOf(r), 1, `tile ${r}`)
  assert.equal(many.layers.layerOf(many.sheetRank), 2)
  // Laid edge to edge, once the code is warm: every tile meets the ground and its neighbours' edges, where a test of every
  // cell of every pair would take seconds.
  const touching = tiledGround(TILES, 1)
  for (let r = 1; r <= TILES; r++) assert.equal(touching.layers.layerOf(r), 1, `tile ${r}`)
  assert.ok(touching.laidMs < 500, `${TILES} tiles laid out in ${touching.laidMs} ms`)
  const cost = {
    place: msPerRun(many.place, few.place),
    move: msPerRun(many.move, few.move),
  }
  console.log(
    `laid out in ${touching.laidMs} ms; ms a run, among ${TILES} and ${TILES / 10}: ${JSON.stringify(cost)}`,
  )
  for (const [what, [among, amongFew]] of Object.entries(cost)) {
    assert.ok(among < 0.25, `one ${what} among ${TILES}: ${among} ms`)
    // A walk of the plane would cost ten times more among ten times the tiles.
    assert.ok(among < 3 * amongFew + 0.002, `one ${what}: ${among} ms, ${amongFew} among a tenth`)
  }
})
