// The render scale's aim (`scaleAim.ts`): a page whose floor cannot hold the display's refresh is
// fitted to the best whole divisor of it the floor holds, 30 images a second at least, where its
// budget stayed the refresh: its scale sank to the floor and its frames took the pace's fractions —
// 22 ms at the floor of a 120 Hz display was begun 2 and 3 refreshes apart at the floor's scale.
import test from 'node:test'
import assert from 'node:assert/strict'
import { aimAfter, createAimReading, slowestAim } from './scaleAim.ts'
import { HZ120, HZ60, refreshControl } from './scaleFit.fixture.ts'
import { delaysOf, intervals, run } from '../cadence.fixture.ts'

/** The aim after `floorMs` at the scale's floor and `drawnMs` as drawn (the floor's by default),
 *  from `aim`, on a refresh of `period` ms, the fit at the defaults' share (a tenth of headroom). */
function aimOf(floorMs: number, aim: number, drawnMs = floorMs, period = HZ120) {
  const reading = { floorMs, drawnMs, period, fit: 0.9, aim }
  return aimAfter(Object.assign(createAimReading(), reading))
}

test('the slowest aim is the slowest whole divisor of the refresh at 30 images a second or more', () => {
  const at = (hz: number) => slowestAim(1000 / hz)
  assert.deepEqual(
    [120, 60, 144, 165, 90, 240, 59.94, 50].map(at),
    [4, 2, 4, 5, 3, 8, 2, 1],
    '120 Hz: 30 a second; 144: 36; 165: 33; a 59.94-Hz refresh is a 60-Hz one; 50 Hz: every one',
  )
})

test('the aim is the fewest refreshes whose target the floor holds, 30 images a second at the slowest', () => {
  assert.equal(aimOf(31.5, 1), 4, '31.5 ms at 120 Hz: 30 a second')
  assert.equal(aimOf(22, 1), 3, '22 ms: 40 a second')
  assert.equal(aimOf(7, 1), 1, 'the refresh held: the display’s own rate')
  assert.equal(aimOf(40, 1), 4, 'past 30 a second: 30, the pace taking the rest')
  assert.equal(aimOf(31.5, 1, 31.5, HZ60), 2, '31.5 ms at 60 Hz: 30 a second')
  assert.equal(aimOf(14, 1, 14, HZ60), 1, '14 ms at 60 Hz: 60 a second')
  assert.equal(aimOf(Number.NaN, 3), 3, 'a cost not read keeps the aim')
})

test('the aim turns once as a cost sways about a target: faster only with a tenth of the target free', () => {
  assert.equal(aimOf(15.1, 2), 3, 'past two refreshes’ 15 ms: three')
  assert.equal(aimOf(14, 3), 3, 'back under 15 ms, but not under 13.5: kept')
  assert.equal(aimOf(13, 3), 2, 'under 13.5: two')
  assert.equal(aimOf(14.9, 2), 2)
  // ±1.5 % about two refreshes' target, a hundred readings: one turn, to three.
  let aim = 2,
    turns = 0
  for (let k = 0; k < 100; k++) {
    const next = aimOf(15 * (1 + 0.015 * Math.sin(k)), aim)
    if (next !== aim) turns++
    aim = next
  }
  assert.deepEqual([aim, turns], [3, 1])
})

test('a faster aim waits for the cost as drawn: a time brought to the floor by its area alone is short', () => {
  // 12 ms brought to the floor holds two refreshes with a tenth free, but the images cost 20 ms at
  // the scale drawn: part of a frame never shrinks with its area, and the floor would pass 13.5.
  assert.equal(aimOf(12, 3, 20), 3)
  assert.equal(aimOf(12, 3, 13), 2, 'the cost as drawn holds it: the floor does')
})

/** An 'auto' page on a 120 Hz display whose images cost `floorMs` at the floor (0.5) and the
 *  square of their scale's ratio to it, behind `cpu` ms of script, run through the loop (`run`) on
 *  a fake device holding two images at most, never waited on: ten seconds, then the two it is
 *  judged on. */
function settled(floorMs: number, cpu?: (k: number) => number) {
  const control = refreshControl('auto'),
    page = { steer: true, cpu },
    cost = (_: number, s: number) => floorMs * (s / 0.5) ** 2
  const first = run(control, 10, cost, undefined, page),
    last = run(control, 2, cost, first.at, page)
  return { control, last }
}

for (const [floorMs, refreshes, rate] of [
  [31.5, 4, 30],
  [22, 3, 40],
] as const)
  test(`${floorMs} ms at the floor on a 120 Hz display: frames ${refreshes} refreshes apart, ${rate} a second, the budget their interval`, () => {
    const { control, last } = settled(floorMs)
    assert.deepEqual(new Set(intervals(last.begun)), new Set([refreshes]), 'begun')
    assert.deepEqual(new Set(intervals(last.shown)), new Set([refreshes]), 'shown')
    assert.deepEqual(new Set(delaysOf(last)), new Set([refreshes]), 'each its interval after')
    assert.ok(Math.abs(control.budgetMs! - refreshes * HZ120) < 1e-9, `${control.budgetMs}`)
    assert.equal(last.saturated, 0, 'never a third image on the device')
    // The image takes the room the aim leaves: 22 ms rises over the floor to 25 ms less its tenth;
    // 31.5 ms, past 33.3 less its tenth, stays at the floor.
    const s = control.wanted(),
      target = refreshes * HZ120 * 0.9
    if (floorMs > target) assert.equal(s, 0.5, 'the floor')
    else {
      assert.ok(s > 0.5, `${s} above the floor`)
      assert.ok(floorMs * (s / 0.5) ** 2 <= target + 1e-9, `${s} within the target`)
    }
  })

// The aim fills its interval: behind 2 or 3 ms of script in turn, a 22.5-ms image ends a little
// before or after the third refresh, and shown as its work ended it came 2 or 4 refreshes after the
// one before. Paced at the aim at the least, each goes on the canvas at its slot, a refresh later.
test('images that end about the aim’s vsync are shown at one delay, a refresh later, three refreshes apart', () => {
  const { last } = settled(22, (k) => (k % 2 ? 2 : 3))
  assert.deepEqual(new Set(intervals(last.begun)), new Set([3]), 'begun')
  assert.deepEqual(new Set(intervals(last.shown)), new Set([3]), 'shown')
  assert.deepEqual(new Set(delaysOf(last)), new Set([4]), 'each four refreshes after its frame')
})
