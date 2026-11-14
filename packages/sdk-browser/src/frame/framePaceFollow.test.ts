// The loop's automatic frame pace (`framePace.ts`) following a cost that moves, on a fake display
// (`cadence.fixture.ts`): slowed as it rises, back as it falls, never a pause apart, and steady
// where it sways less than the margin.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createScaleControl } from './scale/scaleControl.ts'
import { HZ120 } from './scale/scaleFit.fixture.ts'
import { cadence, delaysOf, imagesPerSecond, intervals, run } from './cadence.fixture.ts'
import { createFramePace, paceCost, paceFrame } from './framePace.ts'
import { PAUSE_MS } from './refreshClock.ts'

test('the pace slows as the cost rises and comes back as it falls', () => {
  const control = createScaleControl(undefined)
  let { at } = run(control, 3, () => 5)
  at = run(control, 3, () => 30, at).at
  const slow = run(control, 2, () => 30, at)
  assert.deepEqual(cadence(slow.begun), new Set([3, 4]), '30 ms: 31 ms apart, three and four')
  at = run(control, 3, () => 5, slow.at).at
  assert.deepEqual(cadence(run(control, 2, () => 5, at).begun), new Set([1]), 'back at every one')
})

test('a cost that rises is followed within a second', () => {
  const control = createScaleControl(undefined)
  const settled = run(control, 5, () => 22)
  // 41 ms with the margin: five refreshes, the fraction under them saving less than the margin.
  const risen = run(control, 1, () => 40, settled.at)
  assert.deepEqual(cadence(run(control, 1, () => 40, risen.at).begun), new Set([5]))
})

test('a burst of heavy costs spaces the frames under a pause apart, and the pace comes back after it', () => {
  // On the pace alone: 2.2 s of light frames on time at every refresh, then late frames 50 ms apart
  // whose costs are 150 ms — they ask 18 refreshes, a gap of 150 ms, which a pause (`PAUSE_MS`)
  // would hide from the pace for good —, then 5 s of 5-ms costs at the gaps the pace allows.
  const pace = createFramePace()
  let now = 0
  const frame = (gap: number, cost: number) => {
    now += gap
    paceCost(pace, { drawnAt: now }, cost, { cpuMs: 0 })
    paceFrame(pace, now, { gap, display: HZ120 }, pace.interval)
  }
  while (now < 2200) frame(HZ120, 5)
  for (let i = 0; i < 20; i++) frame(50, 150)
  const longest = Math.ceil(pace.spacing) * HZ120
  assert.ok(pace.spacing > 1 && longest < PAUSE_MS, `slowed to ${pace.spacing}`)
  for (const end = now + 5000; now < end;) {
    assert.ok(pace.interval * HZ120 < PAUSE_MS, 'no frame it spaces is a pause')
    frame(pace.interval * HZ120, 5)
  }
  assert.equal(pace.spacing, 1, 'back at every refresh')
})

test('a cost that falls to fit four refreshes after an opening of 37 ms is shown at their delay, not the opening’s a refresh later', () => {
  // 37 ms at 120 Hz: 4.56 refreshes, each image five on; 31.84 ms and its margin fit four whole,
  // each image four on — the spacing of four refreshes it passes on its way, each image a refresh
  // later, turns back to it.
  const control = createScaleControl(undefined)
  let { at } = run(control, 4, () => 37)
  at = run(control, 3, () => 31.84, at).at
  const steady = run(control, 2, () => 31.84, at)
  assert.deepEqual(new Set(delaysOf(steady)), new Set([4]))
  assert.equal(control.presentsAfter, 3)
})

test('a browser that gives every other refresh from mid-play makes no frame late: one image a refresh given, one delay, never paced to and fro', () => {
  // 5 ms at 60 Hz; from 3 s on the browser gives every other display frame (a battery saver).
  const control = createScaleControl(undefined),
    period = 1000 / 60
  const { at } = run(control, 3, () => 5, undefined, { period })
  const capped = { period, given: (k: number) => k % 2 === 0 }
  const settled = run(control, 2, () => 5, at, capped)
  const steady = run(control, 6, () => 5, settled.at, capped)
  assert.deepEqual(new Set(intervals(steady.begun, period)), new Set([2]))
  assert.deepEqual(new Set(delaysOf(steady, period)), new Set([1]), 'each shown one on')
  assert.equal(control.presentsAfter, 0, 'never paced')
})

test('one heavy image among sparse costs moves no schedule: 17.5 ms at 60 Hz, one in six timed, one of 40 ms', () => {
  // The GPU times one image in six, as a fixed render scale samples them; 54 a second, each image
  // two on, before the heavy one and after it — the frames its own work holds back aside.
  const control = createScaleControl(undefined),
    page = { period: 1000 / 60, cpu: () => 2, every: 6 }
  const { at } = run(control, 6, () => 17.5, undefined, page)
  const before = control.presentsAfter
  let frames = 0
  const spiked = run(control, 3, () => (frames++ === 60 ? 40 : 17.5), at, page)
  assert.ok(imagesPerSecond(spiked.begun) >= 52, `${imagesPerSecond(spiked.begun)} a second`)
  assert.equal(control.presentsAfter, before, 'its delay')
})

test('a loop on time at every refresh whose work fits a refresh keeps every refresh after one heavy image: 16.2 ms behind 2 ms of script at 60 Hz, one of 40 ms', () => {
  // The heavy frame begins its successor late, which times the costs: 16.2 ms fits a refresh, not
  // with the margin — slowed on them, the loop would stay off every refresh once it left the window.
  const control = createScaleControl(undefined),
    page = { period: 1000 / 60, cpu: () => 2 }
  const { at } = run(control, 6, () => 16.2, undefined, page)
  const before = control.presentsAfter
  let frames = 0
  const spiked = run(control, 3, () => (frames++ === 60 ? 40 : 16.2), at, page)
  const after = run(control, 3, () => 16.2, spiked.at, page)
  assert.deepEqual(new Set(intervals(after.begun, page.period)), new Set([1]), 'every refresh')
  assert.equal(control.presentsAfter, before, 'its delay')
})

test('one 100-ms image among 37-ms ones at 120 Hz keeps the schedule and its delay: the loop waits for the device to run out, two images late at most', () => {
  // 4.56 refreshes, each image five on. The frame begun after the heavy one, before its lateness
  // shows, is late behind it; the next begins on an idle device, at the schedule's delay.
  const control = createScaleControl(undefined)
  const { at } = run(control, 6, () => 37)
  const before = control.presentsAfter
  let frames = 0
  const spiked = run(control, 4, () => (frames++ === 20 ? 100 : 37), at)
  const late = delaysOf(spiked).filter((delay) => delay !== before + 1)
  assert.ok(late.length <= 2, `late ${late.join(' ')}`)
  assert.equal(control.presentsAfter, before, 'its delay')
  assert.deepEqual(cadence(spiked.begun.slice(-40)), new Set([4, 5]))
})

test('a cost that falls is followed within 2.5 s, as its mean falls', () => {
  const control = createScaleControl(undefined)
  const slow = run(control, 5, () => 30)
  assert.deepEqual(cadence(run(control, 1, () => 30, slow.at).begun), new Set([3, 4]))
  const fallen = run(control, 3, () => 5, slow.at)
  assert.deepEqual(cadence(run(control, 1, () => 5, fallen.at).begun), new Set([1]))
})

test('a cost a margin under three refreshes comes back to them; one of exactly three keeps its margin', () => {
  // 24 ms and the margin are three refreshes at 120 Hz to the bit: every third refresh.
  const under = createScaleControl(undefined)
  let { at } = run(under, 5, () => 30)
  at = run(under, 3, () => 24, at).at
  assert.deepEqual(cadence(run(under, 2, () => 24, at).begun), new Set([3]))
  // 25 ms leave no margin in three: 26 ms apart, three refreshes and now and then four.
  const exact = createScaleControl(undefined)
  at = run(exact, 5, () => 30).at
  at = run(exact, 3, () => 25, at).at
  const steady = run(exact, 2, () => 25, at).begun
  assert.deepEqual(cadence(steady), new Set([3, 4]))
  assert.ok(Math.abs(imagesPerSecond(steady) - 1000 / 26) < 0.5, `${imagesPerSecond(steady)}`)
})

test('a cost swaying 0.3 ms about the margin under three refreshes comes to them and never sways back', () => {
  const control = createScaleControl(undefined)
  const { at } = run(control, 5, () => 30)
  // 24 ± 0.3 ms over five seconds: the window's mean crosses three refreshes less the margin.
  const sway = (k: number) => 24 + 0.3 * Math.sin((2 * Math.PI * k * HZ120) / 5000)
  const { begun, shown } = run(control, 12, sway, at)
  // Within one sway of the window holding it alone, every third refresh, and there it stays: the
  // window's crests (its mean past 24 ms, past three refreshes with the margin) end at 13.5 s and
  // start again at 16 s, and a spacing that followed them past three would put each image a
  // refresh later from there on, one image shown a refresh after its frame's step.
  const from = begun.findIndex((when) => when >= begun[0] + 8000)
  assert.deepEqual(cadence(begun.slice(from)), new Set([3]))
  assert.deepEqual(intervals(shown.slice(from)), intervals(begun.slice(from)), 'shown as begun')
})
