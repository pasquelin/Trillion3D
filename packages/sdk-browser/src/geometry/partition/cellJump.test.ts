// A view put elsewhere — its eye past 100 m from one frame to the next, a cut — starts every cell it
// wishes at once, as an opening does, where a view that walks there starts them so many at a time:
// the cells of the place it was put in are not left out of its first images a turn of loads at a time.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { noBudget, opened, settled } from './cells.fixture.ts'
import { gridWorld } from './cellReads.fixture.ts'
import { createSourceVelocity } from './sourceVelocity.ts'
import { resolveWorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'

/** The queue's transfers. */
const K = 6
/** A turn of the event loop: what a read takes, and every promise it settles. */
const turn = () => new Promise(setImmediate)

test('a step past 100 m is a jump, told for that step alone; a first sight, a walk or a clock that stood is none', () => {
  const velocity = createSourceVelocity()
  velocity.update([0, 0, 0], 10)
  assert.equal(velocity.jumped, false, 'a view seen the first time')
  velocity.update([1.6, 0, 0], 10.016)
  assert.equal(velocity.jumped, false, 'a walk')
  velocity.update([500, 0, 0], 10.032)
  assert.equal(velocity.jumped, true, 'put 498 m away')
  velocity.update([501, 0, 0], 10.048)
  assert.equal(velocity.jumped, false, 'the step after')
  velocity.update([5000, 0, 0], 10.048)
  assert.equal(velocity.jumped, false, 'a clock that stood measures no step')
})

/** The cell files a 2 × 2 world asks once its view, opened far from every cell, comes among them,
 *  one cell loading at a time at most, the frames at `times` seconds (none: no clock, so no step is measured). */
async function filesAsked(t: TestContext, times?: readonly [number, number]) {
  const world = await gridWorld(t, 2, K, async (_from, _to, respond) => respond())
  await opened(world.cells, world.bytes, false, [1e9, 0, 0])
  const streaming = resolveWorldStreaming({ worldStreamingMaxLoadingCells: 1 })
  const port = (at?: number) => ({ ...world.port, streaming, time: at })
  await settled(world.cells, [1e9, 0, 0], port(times?.[0]), noBudget)
  while (world.streamer.stats().loading + world.streamer.stats().queued > 0) await turn()
  await settled(world.cells, [0, 0, 0], port(times?.[1]), noBudget)
  return world.asked.filter((url) => /\/c\d+\.json$/.test(url)).length
}

test('a view put among the cells asks every one at once, past the cap of one cell loading', async (t) => {
  assert.equal(await filesAsked(t, [1, 1.016]), 4)
})

test('the same view with no step measured asks one cell at a time: the cap holds', async (t) => {
  assert.equal(await filesAsked(t), 1)
})
