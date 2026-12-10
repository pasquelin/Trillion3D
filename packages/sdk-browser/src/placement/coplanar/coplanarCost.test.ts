import test from 'node:test'
import assert from 'node:assert/strict'
import { summaryOf } from '../../../../math/src/scalar/quantile.ts'
import { TILES, tiledGround } from './coplanar.fixture.ts'
import type { CoplanarFlush } from './coplanarLayers.ts'

/** The middle of 21 timings of 100 runs of `run`, in milliseconds a run. */
function msPerRun(run: () => void) {
  const times: number[] = []
  for (let sample = 0; sample < 21; sample++) {
    const start = performance.now()
    for (let i = 0; i < 100; i++) run()
    times.push((performance.now() - start) / 100)
  }
  return summaryOf(times)!.p50
}

/** What one flush did — the detector answers in one object it reuses —: the cells, tiers and
 *  entries it visited, the faces it walked, the placements it laid out. */
function workOf(flush: () => CoplanarFlush) {
  const { visited, walked, laid } = flush()
  return { visited, walked, laid }
}

test('ten thousand tiles on one ground: each one layer up, a sheet laid over them two, all laid out at once in well under a second; one placement and one move take well under a millisecond, and visit no more than among a thousand', () => {
  const many = tiledGround(TILES),
    few = tiledGround(TILES / 10)
  assert.equal(many.layers.layerOf(0), 0)
  for (let r = 1; r <= TILES; r++) assert.equal(many.layers.layerOf(r), 1, `tile ${r}`)
  assert.equal(many.layers.layerOf(many.sheetRank), 2)
  for (const what of ['place', 'move'] as const) {
    // Counted, not timed: a walk of the plane would visit ten times more among ten times the tiles.
    // The tile meets the ground under it, its faces walked and its layer found, each way of a move.
    for (let way = 0; way < 2; way++) {
      const work = workOf(many[what]),
        amongFew = workOf(few[what])
      assert.ok(work.walked > 0 && work.laid > 0, `one ${what} looks: ${JSON.stringify(work)}`)
      assert.deepEqual(
        [work.walked, work.laid],
        [amongFew.walked, amongFew.laid],
        `one ${what} walks and lays out as much among ${TILES} as among a tenth`,
      )
      assert.ok(
        work.visited <= amongFew.visited,
        `one ${what}: ${work.visited} visits among ${TILES}, ${amongFew.visited} among a tenth`,
      )
    }
  }
  // Laid edge to edge, once the code is warm: every tile meets the ground and its neighbours' edges, where a test of every
  // cell of every pair would take seconds.
  const touching = tiledGround(TILES, 1)
  for (let r = 1; r <= TILES; r++) assert.equal(touching.layers.layerOf(r), 1, `tile ${r}`)
  assert.ok(touching.laidMs < 500, `${TILES} tiles laid out in ${touching.laidMs} ms`)
  for (const what of ['place', 'move'] as const) {
    const among = msPerRun(many[what])
    console.log(`laid out in ${touching.laidMs} ms; one ${what} among ${TILES}: ${among} ms`)
    assert.ok(among < 0.25, `one ${what} among ${TILES}: ${among} ms`)
  }
})
