// What a world's frame asks of its clock while it is never paused nor dilated — the world seconds
// of the step (`_worldSeconds`), its time read twice, its pause once — is a product and nothing
// else: 20 000 frames of it, once warm, run no collection and the heap grows by less than one
// boxed number a frame. What it grows by is the compiler's own bookkeeping. The world's parts bound
// to it (`onChange`) are told nothing (`worldClock.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { WorldClock } from './worldClock.ts'
import { FRAMES, settledRuns } from './allocation.fixture.ts'

test('a world that never pauses asks its clock a product a frame, allocating nothing', async () => {
  // The real seconds lived, and what a frame keeps of the clock: numbers written in place.
  const real = new Float64Array(1),
    kept = new Float64Array(3)
  const clock = new WorldClock(() => real[0])
  let told = 0
  clock.onChange(() => told++)
  const frame = () => {
    real[0] += 0.01
    kept[0] += clock._worldSeconds(0.01)
    kept[1] = clock.time
    kept[2] = clock.time + (clock.paused ? 1 : 0)
  }
  const runs = await settledRuns(frame)
  assert.ok(runs.at(-1)!.startsWith('none'), `${FRAMES} frames allocated: ${runs.join('; ')}`)
  assert.ok(Object.is(kept[1], real[0]), 'the time is the real seconds lived, to the bit')
  assert.equal(told, 0, 'no part told a thing')
})
