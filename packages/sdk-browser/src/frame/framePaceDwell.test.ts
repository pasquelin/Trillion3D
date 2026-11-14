// The pace following a cost that steps or drifts (`framePace.ts` `turned`, `within`), on a fake
// display whose device runs each present at its slot (`cadence.fixture.ts`): a slower schedule taken
// at once, a better one once the costlier costs left the window — one turn of the delay per bound a
// cost crosses, none for a cost that sways about one, and the later delay where the one in force
// shows only its whole refreshes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createScaleControl } from './scale/scaleControl.ts'
import { HZ120 } from './scale/scaleFit.fixture.ts'
import { delaysOf, imagesPerSecond, intervals, run, turnsOf } from './cadence.fixture.ts'
import { createFramePace, paceCost, paceFrame, presentsAfter } from './framePace.ts'
import { allowed, SHARE_C, unreadRise } from './paceGridRule.fixture.ts'
import { FALL_MS, FOLLOW_MS } from './paceGridTable.fixture.ts'

test('a better schedule at another delay is taken once the costlier costs left the window, within 2.5 s: 30-ms costs falling to 5 ms at 120 Hz', () => {
  // On the pace alone, every cost filed as its frame is drawn: late at every refresh till slowed
  // to the cost, then at its own interval. Fallen, the 30-ms costs leave the window two seconds on,
  // the last but one a frame before: the schedule at every refresh is taken then, never while two
  // of them are read.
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
  assert.ok(now - fell >= 1900 && now - fell <= 2500, `${now - fell} ms`)
})

test('a cost and its margin of three refreshes to the bit hold them whatever the last bit of the measured refresh: 30-ms costs falling to 24 at 120 Hz turn to every third refresh within 2.7 s', () => {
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

test('a cost that falls from a refresh and a fraction into one turns its delay at a frame begun two refreshes after the last, never putting an image on the canvas at the tick of the one before: 8.4 ms to 5 at 120 Hz', () => {
  // 8.4 ms: 1.13 refreshes, each image two on. Fallen to 5, the frames are begun at every refresh,
  // each image still two on, till the costlier leave the window; a frame begun a refresh after the
  // last at a delay of one would show its image with the last one's, that one never seen.
  const control = createScaleControl(undefined),
    { at } = run(control, 6, () => 8.4)
  assert.equal(control.presentsAfter, 1, 'each image two on')
  const fell = run(control, 4, () => 5, at)
  assert.equal(control.presentsAfter, 0, 'the delay turned')
  assert.ok(!intervals(fell.shown).includes(0), 'an image shown with the next')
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

test('a step to where its delay shows only its whole refreshes turns to the later delay that shows more: 7 ms to 9.1 behind 2 ms of script at 144 Hz, one image in twelve timed', () => {
  // 9.1 ms behind its script fits 1.5 refreshes at delay 2 with 0.6 ms to spare, under the margin:
  // delay 2 shows whole 2, 72 a second, where delay 3 holds 1.455 refreshes, 99 a second.
  const period = 1000 / 144,
    page = { period, cpu: () => 2, every: 12, present: PRESENT },
    control = createScaleControl(undefined),
    { at } = run(control, 6, () => 7, undefined, page),
    followed = run(control, 1.25, () => 9.1, at, page),
    after = run(control, 2, () => 9.1, followed.at, page),
    rate = imagesPerSecond(after.begun)
  assert.ok(rate >= 0.95 * (1000 / 10.1), `${rate} a second`)
  assert.deepEqual(new Set(delaysOf(after, period)), new Set([3]))
})

test('a step of −30 % is followed within 2.75 s at one turn of the delay: 30 ms to 21 at 120 Hz, each image four on', () => {
  // The costlier images leave the window two seconds on, their GPU times read two images late.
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

test('a drift whose trough an earlier delay fits with fewer images keeps its delay: 25 ms behind 2 ms of script drifting ±20 % over 20 s at 60 Hz, one image in twelve timed', () => {
  // 25 ms ± 20 % and its margin stay within two refreshes, with the script and the present too: no
  // bound is crossed. At the trough, 20 ms, delay 2 shows 1.333 refreshes where delay 3 shows 1.322
  // — a turn there saves a refresh of latency for fewer images, and turns back as the cost rises.
  const period = 1000 / 60,
    page = { period, cpu: () => 2, every: 12, present: PRESENT },
    turn = (k: number) => (2 * Math.PI * Math.max(0, k * period - SETTLE_MS)) / 20000,
    cost = (k: number) => 25 * (1 + 0.2 * Math.sin(turn(k))),
    control = createScaleControl(undefined),
    { at } = run(control, SETTLE_MS / 1000, cost, undefined, page),
    { afters } = run(control, 20, cost, at, page)
  assert.equal(turnsOf(afters), 0, `${turnsOf(afters)} turns`)
})

test('a drift that falls to where an earlier delay shows a hair more images keeps its delay: 20 ms behind 6 ms of script drifting ±20 % over 20 s at 60 Hz, one image in twelve timed', () => {
  // 20 ms ± 20 % and its margin stay within two refreshes, with the script and the present too: no
  // bound is crossed. Falling, delay 2 shows 1.079 refreshes where delay 3 shows 1.081 — a turn
  // there saves a refresh of latency for a fifth of a percent more images, and turns back as the
  // cost rises again.
  const period = 1000 / 60,
    page = { period, cpu: () => 6, every: 12, present: PRESENT },
    turn = (k: number) => (2 * Math.PI * Math.max(0, k * period - SETTLE_MS)) / 20000,
    cost = (k: number) => 20 * (1 + 0.2 * Math.sin(turn(k))),
    control = createScaleControl(undefined),
    { at } = run(control, SETTLE_MS / 1000, cost, undefined, page),
    { afters } = run(control, 20, cost, at, page)
  assert.equal(turnsOf(afters), 0, `${turnsOf(afters)} turns`)
})

test('a cost that falls never turns the delay later: 24 ms falling to 16 over 8 s at 120 Hz', () => {
  // From 19 ms down to 17 the least spacing a refresh earlier climbs in steps the later delay's does
  // not: the later shows 3 % more images there, a band of the cost a fall crosses into.
  const fall = (k: number) => 24 - Math.min(8, Math.max(0, k * HZ120 - SETTLE_MS) / 1000)
  const { ran } = played(fall, 9, fall, 0),
    later = ran.afters.slice(1).filter((after, i) => after > ran.afters[i]).length
  assert.equal(later, 0, `${later} turns later of ${turnsOf(ran.afters)}`)
})

test('a cost that steps down never turns the delay later and back: 24 ms stepping to 16 at 120 Hz', () => {
  // Read as it leaves the window, the step mixes both levels: its reading passes through the band
  // where a later delay shows 3 % more (from 23.8 ms), a fall all the same (`upward`).
  const { ran } = played(
      () => 24,
      6,
      () => 16,
      0,
    ),
    later = ran.afters.slice(1).filter((after, i) => after > ran.afters[i]).length
  assert.equal(later, 0, `${later} turns later of ${turnsOf(ran.afters)}`)
})

test('a drift of ±20 % over 20 s timed one image in twelve and the next, every image where the schedule has less room than the margin, shows its images late only at a turn of the delay but for the one to three begun before the pace read its rise: 37 ms at 120 Hz', () => {
  // 4.56 refreshes at delay 5 leave the frame after a short interval 0.25 ms to spare: the drift
  // takes it 0.11 s in, and its rise is read from its third or fourth cost, about 0.2 s in, the
  // images begun between shown a refresh late whatever the timer. Timed one in twelve, its costs
  // came half a second apart, and the images were late till the second half-second.
  const cost = drift(37),
    { ran } = played(cost, 20, cost, 0, 12),
    delays = delaysOf(ran),
    images = ran.begun.map((at, i) => ({
      at,
      rising: ran.risings[i],
      late: delays[i] > ran.afters[i] + 1,
    })),
    late = images.filter((image) => image.late).length,
    excused = unreadRise(images, SETTLE_MS, (image) => image.late).size,
    changes = delays.slice(1).filter((delay, i) => delay !== delays[i]).length,
    crossings = crossingsOf(ran.begun, cost)
  assert.equal(late, excused, `${late} images late, ${excused} begun before the rise was read`)
  assert.ok(changes <= crossings, `${changes} changes of delay, ${crossings} crossings`)
  assert.ok(turnsOf(ran.afters) <= crossings, `${turnsOf(ran.afters)} turns`)
})

/** The least share, over the two-second windows of `ran` from `FOLLOW_MS` into the drift, of the
 *  images a second the costliest frame begun in the window or the `FALL_MS` before it allows: rule
 *  (c) as the pace grid judges a drift. */
function worstShare(ran: { begun: number[]; shown: number[] }, cost: (k: number) => number) {
  let worst = Infinity
  for (let from = SETTLE_MS + FOLLOW_MS; from + 2000 <= SETTLE_MS + 20000; from += 1000) {
    let costliest = 0,
      first = -1,
      last = -1
    for (let i = 0; i < ran.begun.length; i++) {
      const at = ran.begun[i]
      if (at >= from - FALL_MS && at < from + 2000)
        costliest = Math.max(costliest, cost(Math.round(at / HZ120)))
      if (at < from || at >= from + 2000) continue
      if (first < 0) first = i
      last = i
    }
    const rate = ((last - first) * 1000) / (ran.shown[last] - ran.shown[first])
    worst = Math.min(worst, rate / allowed(1000 / HZ120, costliest))
  }
  return worst
}

test('a drift of ±20 % over 20 s timed one image in twelve and the next shows in every two seconds 95 % of the images its costliest frame allows: 20 and 37 ms at 120 Hz', () => {
  // The noise of costs filed half a second apart passes the far edge of a delay's fraction before
  // the cost does: 37 ms rises to 44.4, 0.9 ms under the edge of the fraction shown six refreshes
  // on. The fraction is kept while the delay waits within its band, never the whole six refreshes.
  for (const base of [20, 37]) {
    const cost = drift(base),
      share = worstShare(played(cost, 20, cost, 0, 12).ran, cost)
    assert.ok(share >= SHARE_C, `${base} ms: ${share.toFixed(3)} of its images`)
  }
})

test('a cost swaying 5 % about a bound from image to image never turns the delay: 24 ms at 120 Hz', () => {
  // 22.8 to 25.2 ms: with its margin, about three refreshes.
  let images = 0
  const gpu = () => 24 * (1 + 0.05 * (2 * ((images++ * 0.618034) % 1) - 1))
  const { ran, delays } = played(gpu, 10, gpu, 0)
  assert.equal(turnsOf(ran.afters), 0)
  assert.equal(delays.length, 1, delays.join(' '))
})
