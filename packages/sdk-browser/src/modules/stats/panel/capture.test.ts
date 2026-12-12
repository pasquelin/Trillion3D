// The capture's choice of images on the world's clock: on its grid while on time, never two at
// once after a stall, cut short at its most or once there is no room for the next, and said so;
// a withheld image's record taken while busy, as it makes no picture.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { FrameMetrics } from '../../../../../sdk-core/src/contracts/metrics.ts'
import { cadence } from './captureCadence.ts'
import { appendAll } from '../../../../../math/src/sequence/lists.ts'

/** The images `pick` takes of frames at `times`, ms. */
function taken(pick: ReturnType<typeof cadence>, times: readonly number[]) {
  const kept: number[] = []
  for (const at of times) {
    const asked = pick({ imageAtMs: at } as FrameMetrics, kept.length)
    if (asked === 'stop') break
    if (asked === 'take') kept.push(at)
  }
  return kept
}

test('a cadence keeps its grid while on time, and never two within half a step after a stall', () => {
  const pick = cadence({ everyMs: 100, forMs: null, most: 100 })
  // 60 images a second; a stall of 164 ms (80 ms late on the grid), another of 296 ms.
  const times = [0, 16, 33, 50, 66, 83, 100, 116, 133, 150, 166, 183, 200, 216]
  appendAll(
    times,
    Array.from({ length: 15 }, (_, k) => 380 + k * 16),
  )
  appendAll(
    times,
    Array.from({ length: 9 }, (_, k) => 900 + k * 16),
  )
  assert.deepEqual(taken(pick, times), [0, 100, 200, 380, 492, 588, 900, 1012])
  assert.equal(pick.cut, null)
})

test('a cadence of every image takes them all for its length', () => {
  const pick = cadence({ everyMs: 0, forMs: 50, most: 100 })
  assert.deepEqual(
    taken(pick, [10, 26, 43, 60, 76]),
    [10, 26, 43],
    'less than 50 ms past the first',
  )
  assert.equal(pick.cut, null, 'ended at its length, not cut')
  const untilStopped = cadence({ everyMs: 0, forMs: 0, most: 100 })
  assert.deepEqual(taken(untilStopped, [0, 16, 33]), [0, 16, 33], 'a length of 0: until stopped')
})

test('a cadence is cut at its most, said so, and takes none while busy', () => {
  const most = cadence({ everyMs: 0, forMs: null, most: 3 })
  assert.deepEqual(taken(most, [0, 16, 33, 50, 66]), [0, 16, 33])
  assert.deepEqual(most.cut, { kept: 3, sinceMs: 33, by: 'most' }, 'its time the last one kept')
  let busy = false
  const waiting = cadence({ everyMs: 0, forMs: null, most: 100, busy: () => busy })
  assert.equal(waiting({ imageAtMs: 0 } as FrameMetrics, 0), 'take')
  busy = true
  assert.equal(waiting({ imageAtMs: 16 } as FrameMetrics, 1), 'skip')
  assert.equal(waiting.cut, null)
  // A withheld image makes no picture: kept as its record whatever keeps the pictures busy.
  const withheld = { imageAtMs: 100, frameVerdict: 'withheld' } as FrameMetrics
  assert.equal(waiting(withheld, 1), 'take', 'a withheld record taken while busy')
})
