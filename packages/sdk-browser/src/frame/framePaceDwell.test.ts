// The pace following a cost that steps or drifts (`framePace.ts` `DWELL_MS`), on a fake display
// whose device runs each present at its slot (`cadence.fixture.ts`): a slower schedule taken at
// once, a better one once the window has held it half a second — one turn of the delay per bound a
// cost crosses, none for a cost that sways about one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createScaleControl } from './scale/scaleControl.ts'
import { HZ120 } from './scale/scaleFit.fixture.ts'
import { delaysOf, run, turnsOf } from './cadence.fixture.ts'
import { createFramePace, paceCost, paceFrame, presentsAfter } from './framePace.ts'

test('a better schedule at another delay is taken once the window has held it half a second: 30-ms costs falling to 5 ms at 120 Hz', () => {
  // On the pace alone, every cost filed as its frame is drawn: late at every refresh till slowed
  // to the cost, then at its own interval. Fallen, the 30-ms costs leave the window two seconds on;
  // the schedule at every refresh, held half a second then, is taken 2.5 s after the fall.
  const pace = createFramePace()
  let now = 0
  const frame = (cost: number, gap: number) => {
    now += gap
    paceCost(pace, now, cost, 0)
    paceFrame(pace, now, gap, HZ120, pace.interval)
  }
  while (pace.spacing === 1 && now < 4000) frame(30, 4 * HZ120)
  while (now < 6000) frame(30, pace.interval * HZ120)
  assert.ok(pace.spacing > 3, `${pace.spacing} refreshes`)
  const delay = presentsAfter(pace),
    fell = now
  while (presentsAfter(pace) === delay && now < fell + 5000) frame(5, pace.interval * HZ120)
  assert.ok(now - fell >= 2400 && now - fell <= 2700, `${now - fell} ms`)
})

test('a cost and its margin of three refreshes to the bit hold them whatever the last bit of the measured refresh: 30-ms costs falling to 24 at 120 Hz turn to every third refresh within the window and its dwell', () => {
  // The refresh as a clock measures it, a last bit over or under its length from frame to frame;
  // 24 ms and the margin are three refreshes at either, each image three on.
  const pace = createFramePace()
  let now = 0,
    frames = 0
  const frame = (cost: number, refreshes = pace.interval) => {
    const period = HZ120 + (frames++ % 2 ? 1e-12 : -1e-12)
    now += refreshes * period
    paceCost(pace, now, cost, 0)
    paceFrame(pace, now, refreshes * period, period, pace.interval)
  }
  while (pace.spacing === 1 && now < 4000) frame(30, 4)
  while (now < 6000) frame(30)
  assert.ok(pace.spacing > 3, `${pace.spacing} refreshes`)
  const fell = now,
    three = () => pace.spacing === 3 && presentsAfter(pace) === 2
  while (!three() && now < fell + 5000) frame(24)
  assert.ok(now - fell <= 2700, `${now - fell} ms, ${pace.spacing} refreshes`)
  for (const end = now + 2000; now < end;) frame(24)
  assert.ok(three(), `${pace.spacing} refreshes, ${presentsAfter(pace)} after`)
})

/** A present's own GPU time, ms. */
const PRESENT = 0.25

/** The settling run's length, ms. */
const SETTLE_MS = 6000

/** `from` (by refresh) played for `SETTLE_MS` at 120 Hz, then `gpu` for `seconds`, the GPU timing
 *  one image in `every` and the next: that run, and the delays of its images begun `since` ms after
 *  its start and on. */
function played(
  from: (k: number) => number,
  seconds: number,
  gpu: (k: number) => number,
  since: number,
  every = 1,
) {
  const page = { present: PRESENT, every },
    control = createScaleControl(undefined),
    { at } = run(control, SETTLE_MS / 1000, from, undefined, page),
    start = at.refresh * HZ120,
    ran = run(control, seconds, gpu, at, page),
    first = ran.begun.findIndex((when) => when >= start + since)
  return { ran, delays: [...new Set(delaysOf(ran).slice(first))] }
}

test('a step of +30 % is followed within a second at one turn of the delay: 20 ms to 26 at 120 Hz, each image four on', () => {
  const { ran, delays } = played(
    () => 20,
    3,
    () => 26,
    1000,
  )
  assert.ok(turnsOf(ran.afters) <= 1, `${turnsOf(ran.afters)} turns`)
  assert.deepEqual(delays, [4], delays.join(' '))
})

test('a step of −30 % is followed within the window and the dwell at one turn of the delay: 30 ms to 21 at 120 Hz, each image four on', () => {
  // The costlier images leave the window two seconds on, their GPU times read two images late; the
  // better schedule held half a second then.
  const { ran, delays } = played(
    () => 30,
    4,
    () => 21,
    2750,
  )
  assert.ok(turnsOf(ran.afters) <= 1, `${turnsOf(ran.afters)} turns`)
  assert.deepEqual(delays, [4], delays.join(' '))
})

/** A cost of `base` ms drifting ±20 % over 20 s, by refresh, from the settling run's end. */
const drift = (base: number) => (k: number) =>
  base * (1 + 0.2 * Math.sin((2 * Math.PI * Math.max(0, k * HZ120 - SETTLE_MS)) / 20000))

/** The bounds `cost` crosses from image to image of those begun at `begun`, as the rule names them:
 *  the cost and its margin, and with its present, each a whole number of refreshes. */
function crossingsOf(begun: number[], cost: (k: number) => number) {
  let crossings = 0
  for (let k = 1; k < begun.length; k++) {
    const [now, last] = [k, k - 1].map((i) => cost(Math.round(begun[i] / HZ120)))
    for (const extra of [1, 1 + PRESENT])
      crossings += Number(Math.ceil((now + extra) / HZ120) !== Math.ceil((last + extra) / HZ120))
  }
  return crossings
}

test('a drift of ±20 % over 20 s turns the delay no more often than the cost crosses a bound: 20 ms at 120 Hz', () => {
  const cost = drift(20),
    { ran } = played(cost, 20, cost, 0),
    crossings = crossingsOf(ran.begun, cost)
  assert.ok(
    turnsOf(ran.afters) <= crossings,
    `${turnsOf(ran.afters)} turns, ${crossings} crossings`,
  )
})

test('a drift of ±20 % over 20 s timed one image in twelve and the next shows its images late only at a turn of the delay: 37 ms at 120 Hz', () => {
  // The costs filed a quarter to half a second apart while the cost moves up to 2.3 ms a second: a
  // schedule kept on the costs filed last, with no margin, shows images a refresh late at each rise.
  const cost = drift(37),
    { ran } = played(cost, 20, cost, 0, 12),
    delays = delaysOf(ran),
    changes = delays.slice(1).filter((delay, i) => delay !== delays[i]).length,
    crossings = crossingsOf(ran.begun, cost)
  assert.ok(changes <= crossings, `${changes} changes of delay, ${crossings} crossings`)
  assert.ok(turnsOf(ran.afters) <= crossings, `${turnsOf(ran.afters)} turns`)
})

test('a cost swaying 5 % about a bound from image to image never turns the delay: 24 ms at 120 Hz', () => {
  // 22.8 to 25.2 ms: with its margin, about three refreshes.
  let images = 0
  const gpu = () => 24 * (1 + 0.05 * (2 * ((images++ * 0.618034) % 1) - 1))
  const { ran, delays } = played(gpu, 10, gpu, 0)
  assert.equal(turnsOf(ran.afters), 0)
  assert.equal(delays.length, 1, delays.join(' '))
})
