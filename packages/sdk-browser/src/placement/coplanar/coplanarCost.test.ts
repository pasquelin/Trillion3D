import test from 'node:test'
import assert from 'node:assert/strict'
import { TILES, tiledGround } from './coplanar.fixture.ts'
import { FLUSH_COST } from './coplanarLayers.ts'

/** How much more work a layout of ten times the tiles may take: ten times, and at most twice as
 *  much a tile — a walk of the plane at each tile would take a hundred times. */
const LAID_TEN_TIMES = 20

// Counted, not timed: the detector's visits and the rest of its steps (`CoplanarFlush`), which no
// load of the machine moves.
test('ten thousand tiles on one ground: each one layer up, a sheet laid over them two, all laid out at once with at most twice the work a tile of a thousand; one placement and one move do no more work than among a thousand, and less than one flush may spend', () => {
  const many = tiledGround(TILES),
    few = tiledGround(TILES / 10)
  assert.equal(many.layers.layerOf(0), 0)
  for (let r = 1; r <= TILES; r++) assert.equal(many.layers.layerOf(r), 1, `tile ${r}`)
  assert.equal(many.layers.layerOf(many.sheetRank), 2)
  for (const what of ['place', 'move'] as const) {
    // The tile moved stands at the same place on both grounds, among the same neighbours: a walk of
    // the plane would visit ten times more among ten times the tiles, a step over every placement
    // take ten times more. It meets the ground under it, its faces walked and its layer found, each
    // way of a move.
    for (let way = 0; way < 2; way++) {
      // Two detectors, each its own answer: neither read over by the other's flush.
      const work = many[what](),
        amongFew = few[what]()
      assert.ok(work.walked > 0 && work.laid > 0, `one ${what} looks: ${JSON.stringify(work)}`)
      assert.deepEqual(
        [work.walked, work.laid],
        [amongFew.walked, amongFew.laid],
        `one ${what} walks and lays out as much among ${TILES} as among a tenth`,
      )
      assert.ok(
        work.visited <= amongFew.visited && work.steps <= amongFew.steps,
        `one ${what}: ${work.visited} visits and ${work.steps} steps among ${TILES}, ${amongFew.visited} and ${amongFew.steps} among a tenth`,
      )
      assert.ok(
        work.visited + work.steps < FLUSH_COST,
        `one ${what}: ${work.visited + work.steps} of work, one flush spends ${FLUSH_COST}`,
      )
    }
  }
  // Laid edge to edge: every tile meets the ground and its neighbours' edges, where a test of every
  // cell of every pair would take a hundred times the work among ten times the tiles.
  const touching = tiledGround(TILES, 1),
    touchingFew = tiledGround(TILES / 10, 1)
  for (let r = 1; r <= TILES; r++) assert.equal(touching.layers.layerOf(r), 1, `tile ${r}`)
  console.log(`laid out: ${touching.laidWork} of work, ${touchingFew.laidWork} among a tenth`)
  assert.ok(
    touching.laidWork <= LAID_TEN_TIMES * touchingFew.laidWork,
    `${TILES} tiles laid out with ${touching.laidWork} of work, a tenth with ${touchingFew.laidWork}`,
  )
})
