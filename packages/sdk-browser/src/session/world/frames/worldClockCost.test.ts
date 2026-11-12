// What a world's frame asks of its clock while it is never paused nor dilated — the world seconds
// of the step (`_worldSeconds`), its time twice (`_worldTime`), its pause once — is a product and
// nothing else, handed and given back in a typed slot, never through a call's argument or result,
// which the optimiser boxes where it does not inline the call: 20 000 frames of it, once warm, run
// no collection and the heap grows by less than one boxed number a frame, whatever it inlines. The
// world's parts bound to it (`onChange`) are told nothing (`worldClock.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { WorldClock } from './worldClock.ts'
import { FRAMES, settledRuns } from './allocation.fixture.ts'

test('a world that never pauses asks its clock a product a frame, allocating nothing', async () => {
  // The real seconds lived, and what a frame hands its clock and reads back: numbers in place.
  const real = new Float64Array(1),
    slots = new Float64Array(3)
  const clock = new WorldClock(() => real[0])
  let told = 0
  clock.onChange(() => told++)
  const frame = () => {
    real[0] += 0.01
    slots[0] = 0.01
    clock._worldSeconds(slots, 0)
    for (let read = 1; read < 3; read++) {
      slots[read] = real[0]
      clock._worldTime(slots, read)
    }
    slots[2] += clock.paused ? 1 : 0
  }
  const runs = await settledRuns(frame)
  assert.ok(runs.at(-1)!.startsWith('none'), `${FRAMES} frames allocated: ${runs.join('; ')}`)
  assert.ok(Object.is(slots[0], 0.01), 'a step lives its own seconds, to the bit')
  assert.ok(Object.is(slots[1], real[0]), 'the time is the real seconds lived, to the bit')
  assert.ok(Object.is(clock.time, real[0]), 'and the time a page reads the same')
  assert.equal(told, 0, 'no part told a thing')
})
