// The loop's automatic frame pace (`framePace.ts`) following a cost that moves, on a fake display
// (`cadence.fixture.ts`): slowed as it rises, back as it falls, never a pause apart, and steady
// where it sways less than the margin.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createScaleControl } from './scale/scaleControl.ts'
import { HZ120 } from './scale/scaleFit.fixture.ts'
import { cadence, imagesPerSecond, intervals, run } from './cadence.fixture.ts'
import { createFramePace, paceCost, paceFrame } from './framePace.ts'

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

test('a burst of heavy costs spaces the frames 51 ms apart at most, and the pace comes back after it', () => {
  // On the pace alone: 2.2 s of light frames on time at every refresh, then late frames 50 ms apart
  // whose costs are 150 ms — they ask 18 refreshes, a gap of 150 ms, which a pause (`PAUSE_MS`)
  // would hide from the pace for good —, then 5 s of 5-ms costs at the gaps the pace allows.
  const pace = createFramePace()
  let now = 0
  const frame = (gap: number, cost: number) => {
    now += gap
    paceCost(pace, now, cost, 0)
    paceFrame(pace, now, gap, HZ120, pace.interval)
  }
  while (now < 2200) frame(HZ120, 5)
  for (let i = 0; i < 20; i++) frame(50, 150)
  assert.ok(pace.spacing > 1 && pace.spacing <= 51 / HZ120 + 1e-9, `slowed to ${pace.spacing}`)
  for (const end = now + 5000; now < end;) {
    assert.ok(pace.interval * HZ120 < 100, 'no frame it spaces is a pause')
    frame(pace.interval * HZ120, 5)
  }
  assert.equal(pace.spacing, 1, 'back at every refresh')
})

test('a cost that falls is followed within a window, as its mean falls', () => {
  const control = createScaleControl(undefined)
  const slow = run(control, 5, () => 30)
  assert.deepEqual(cadence(run(control, 1, () => 30, slow.at).begun), new Set([3, 4]))
  const fallen = run(control, 2.2, () => 5, slow.at)
  assert.deepEqual(cadence(run(control, 1, () => 5, fallen.at).begun), new Set([1]))
})

test('a cost a margin under three refreshes comes back to them; one of exactly three keeps its margin', () => {
  // 24 ms and the margin are three refreshes at 120 Hz to the bit: every third refresh.
  const under = createScaleControl(undefined)
  let { at } = run(under, 5, () => 30)
  at = run(under, 2.5, () => 24, at).at
  assert.deepEqual(cadence(run(under, 2, () => 24, at).begun), new Set([3]))
  // 25 ms leave no margin in three: 26 ms apart, three refreshes and now and then four.
  const exact = createScaleControl(undefined)
  at = run(exact, 5, () => 30).at
  at = run(exact, 2.5, () => 25, at).at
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
