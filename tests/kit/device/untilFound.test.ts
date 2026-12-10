// The wait a proof gives a world to open (`untilFound`): frame after frame until it answers, for the frames asked and,
// past them, until the time asked has passed — a world opening behind a cold compile, whose frames the compile eats on a
// busy machine, is given the time, not only a count of frames —; none when it never answers.
import test from 'node:test'
import assert from 'node:assert/strict'
import { untilFound } from './frame.ts'

/** A world that answers at frame `opensAt`, each frame taking `frameMs` of a clock of its own. */
function world(opensAt: number, frameMs: number) {
  let frame = 0,
    clock = 0
  return {
    tick: async () => void ((frame += 1), (clock += frameMs)),
    found: () => (frame >= opensAt ? frame : undefined),
    now: () => clock,
    frames: () => frame,
  }
}

test('a world that opens past the frames asked but within the time asked is waited for', async () => {
  const slow = world(1500, 30)
  assert.equal(
    await untilFound(slow.tick, slow.found, { frames: 1200, ms: 60_000, now: slow.now }),
    1500,
  )
})

test('a world that never opens is given up once both the frames and the time have passed', async () => {
  const never = world(Infinity, 16)
  assert.equal(
    await untilFound(never.tick, never.found, { frames: 1200, ms: 60_000, now: never.now }),
    undefined,
  )
  assert.equal(never.frames(), Math.ceil(60_000 / 16), 'the time ran out after the frames')
  const fast = world(Infinity, 100)
  await untilFound(fast.tick, fast.found, { frames: 1200, ms: 60_000, now: fast.now })
  assert.equal(fast.frames(), 1200, 'the frames ran out after the time')
})
