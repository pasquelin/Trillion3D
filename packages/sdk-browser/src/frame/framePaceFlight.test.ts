// The main images on the device and the misses that move the phase (`framePaceFlight.ts` `behind`),
// on a refresh of 120 Hz: dues and ticks in refreshes, the device's answers as the count of images
// it still runs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { behind, createFlight, flightSent } from './framePaceFlight.ts'

const P = 1000 / 120

/** Whether `ms` is `refreshes` of `P`, to the rounding of their sums. */
const at = (ms: number, refreshes: number) => Math.abs(ms - refreshes * P) < 1e-9

test('a pace that gives its images the most time it may: a miss moves the phase once; the first image begun on that phase late too, and those right behind it, move nothing — the device runs every image slower than the schedule — till one is on time', () => {
  const f = createFlight()
  flightSent(f, 5 * P)
  assert.equal(behind(f, 1, 5 * P, P, true), true, 'late at its refresh: the tick left out')
  assert.equal(behind(f, 1, 6 * P, P, true), true, 'still on the device a refresh on')
  assert.ok(at(f.shift, 2), `the frame begun next two refreshes past its cadence: ${f.shift}`)
  assert.equal(f.missed, 2)
  // Its answer came; the frame begun after it, on the phase it set, is late too.
  flightSent(f, 11 * P)
  assert.equal(
    behind(f, 1, 11 * P, P, true),
    false,
    'the first image on the new phase: no tick left out',
  )
  assert.equal(behind(f, 1, 12 * P, P, true), false, 'nor while it stays on the device')
  // The next, encoded while the device ran that one, late as well: the same run.
  flightSent(f, 15 * P)
  assert.equal(behind(f, 1, 15 * P, P, true), false, 'right behind a late image that moved nothing')
  assert.equal(f.missed, 2, 'the run moved the phase once')
  assert.ok(at(f.shift, 2), 'and asked no more wait')
  // One on time — answered before its refresh —, then a late one: a miss again.
  flightSent(f, 19 * P)
  assert.equal(behind(f, 0, 19 * P, P, true), false)
  flightSent(f, 23 * P)
  assert.equal(behind(f, 1, 23 * P, P, true), true, 'a miss after an image on time moves the phase')
  assert.equal(f.missed, 3)
})

test('an image on the device behind the one that moved the phase, late on the refresh it moved to, moves it again: a second slow image, not the schedule', () => {
  // Each image a refresh later: the one begun after it already sent when the first misses.
  const f = createFlight()
  flightSent(f, 3 * P)
  flightSent(f, 5 * P)
  assert.equal(behind(f, 2, 3 * P, P, true), true, 'the first late: both move a refresh')
  assert.ok(at(f.dues[1], 6), `the second due a refresh later: ${f.dues[1] / P}`)
  assert.equal(behind(f, 1, 6 * P, P, true), true, 'the second late on its moved refresh too')
  assert.equal(f.missed, 2)
  // The frame begun after both, late on the phase they set: the schedule holds no image.
  flightSent(f, 11 * P)
  assert.equal(behind(f, 1, 11 * P, P, true), false)
})

test('a pace that may still give its images more time: every miss moves the phase, the first image begun on it too — the images on one delay, the frames the moves leave late what the pace slows on', () => {
  const f = createFlight()
  flightSent(f, 5 * P)
  assert.equal(behind(f, 1, 5 * P, P, false), true)
  assert.equal(behind(f, 0, 7 * P, P, false), false, 'answered')
  flightSent(f, 11 * P)
  assert.equal(behind(f, 1, 11 * P, P, false), true, 'the first image on the new phase moves it')
  flightSent(f, 16 * P)
  assert.equal(behind(f, 1, 17 * P, P, false), true, 'and the one behind it')
  assert.equal(f.missed, 1 + 1 + 2)
})
