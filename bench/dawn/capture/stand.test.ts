// Where the bench's clock stands, a world on a fixed time step stands with it: its clock paused for
// those frames, run again after; a pause the page made is the page's, never undone by the bench.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fixedStep, standWorld } from './stand.ts'

test('the bench pauses the world while its clock stands and gives back its own pause alone', () => {
  const world = { clock: { paused: false } }
  const seen: boolean[] = []
  for (const frozen of [true, true, false, false]) {
    standWorld(world, frozen)
    seen.push(world.clock.paused)
  }
  assert.deepEqual(seen, [true, true, false, false])
  const page = { clock: { paused: true } }
  standWorld(page, true)
  standWorld(page, false)
  assert.equal(page.clock.paused, true, 'the page paused it: it stays paused')
  assert.deepEqual([fixedStep({ BENCH_FIXED_STEP_MS: '8.3' }), fixedStep({})], [true, false])
})
