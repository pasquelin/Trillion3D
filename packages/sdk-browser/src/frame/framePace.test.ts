// The loop's automatic frame pace (`framePace.ts`) on a fake 120 Hz display (`cadence.fixture.ts`):
// a scene the device cannot draw on every refresh is begun and shown on an even cadence of whole
// refreshes, never two images begun a refresh apart and shown three apart.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createScaleControl } from './scale/scaleControl.ts'
import { HISTORY } from './scale/scaleTargets.ts'
import { HZ120 } from './scale/scaleFit.fixture.ts'
import { intervals, run } from './cadence.fixture.ts'
import { createFramePace, paceCost, paceFrame } from './framePace.ts'

/** The set of the intervals, in refreshes, between the images of `times`. */
const cadence = (times: number[]) => new Set(intervals(times))

test('a scene the GPU draws in 22 ms at 120 Hz is begun and shown on every third refresh', () => {
  const control = createScaleControl(undefined)
  // The pace judges two seconds of frames: settled within three.
  const settled = run(control, 3, () => 22)
  const steady = run(control, 2, () => 22, settled.at)
  assert.deepEqual(cadence(steady.begun), new Set([3]), 'each image draws three refreshes on')
  assert.deepEqual(cadence(steady.shown), new Set([3]), 'and is shown three refreshes on')
})

test('a scene drawn within a refresh is drawn on every refresh', () => {
  const control = createScaleControl(undefined)
  const settled = run(control, 3, () => 5)
  assert.deepEqual(cadence(run(control, 2, () => 5, settled.at).shown), new Set([1]))
})

test('a frame a hair under three refreshes is paced at four: it is given a margin to be on time', () => {
  const control = createScaleControl(undefined)
  const settled = run(control, 3, () => 24.5)
  assert.deepEqual(cadence(run(control, 2, () => 24.5, settled.at).begun), new Set([4]))
})

test('a main thread that holds each frame two refreshes or so is paced as a slow GPU would be', () => {
  const control = createScaleControl(undefined)
  // 15 then 18 ms of script a frame, 5 of GPU: the frames would begin two and three refreshes apart.
  let frames = 0
  const cpu = () => (frames++ % 2 ? 18 : 15)
  const settled = run(control, 6, () => 5, undefined, { cpu })
  assert.deepEqual(cadence(run(control, 2, () => 5, settled.at, { cpu }).begun), new Set([3]))
})

test('the pace slows as the cost rises and comes back as it falls', () => {
  const control = createScaleControl(undefined)
  let { at } = run(control, 3, () => 5)
  at = run(control, 3, () => 30, at).at
  const slow = run(control, 2, () => 30, at)
  assert.deepEqual(cadence(slow.begun), new Set([4]), '30 ms: every fourth refresh')
  at = run(control, 3, () => 5, slow.at).at
  assert.deepEqual(cadence(run(control, 2, () => 5, at).begun), new Set([1]), 'back at every one')
})

test("a page's frame cap stays the floor: frames on time under it leave the pace at every refresh", () => {
  // 30 a second at 120 Hz: every fourth refresh. Its frames are on time and slow nothing.
  const capped = createScaleControl(undefined, 30)
  const settled = run(capped, 3, () => 5)
  assert.deepEqual(cadence(run(capped, 2, () => 5, settled.at).begun), new Set([4]))
  // A cost past the cap's interval paces past it.
  const over = createScaleControl(undefined, 30)
  const slowed = run(over, 3, () => 40)
  assert.deepEqual(cadence(run(over, 2, () => 40, slowed.at).begun), new Set([5]))
})

test('a scale the dynamic resolution can still lower is fitted to the refresh, never paced', () => {
  const control = createScaleControl('auto')
  // 10 ms at the scale's least: paced at two refreshes. Then a scene the resolution fits above its
  // least, a little under a refresh — a cost the pace, judging it alone, would hold at two.
  const heavy = run(control, 4, (_, s) => 40 * s * s, undefined, { steer: true })
  assert.equal(control.wanted(), control.bounds.min)
  assert.deepEqual(cadence(heavy.begun.slice(-30)), new Set([2]), 'paced at the least scale')
  const later = run(control, 4, (_, s) => 20 * s * s, heavy.at, { steer: true })
  const steady = run(control, 2, (_, s) => 20 * s * s, later.at, { steer: true })
  assert.ok(control.wanted() > control.bounds.min, `${control.wanted()}`)
  assert.deepEqual(cadence(steady.begun), new Set([1]))
})

test('a GPU timer gone silent puts the pace back at every refresh', () => {
  const control = createScaleControl(undefined)
  const paced = run(control, 3, () => 22)
  // No GPU time read for `HISTORY` images: the timer is none (`tickScale`).
  let { at } = paced
  for (let k = 0; k < HISTORY + 2; k++) {
    control.tick((at.refresh + 3 * k) * HZ120, true)
    control.drew(1, false)
  }
  at = { refresh: at.refresh + 3 * (HISTORY + 2), free: 0 }
  // The device's own admission alone paces it again: two images queued, then one a refresh on.
  const free = run(control, 1, () => 22, at)
  assert.ok(cadence(free.begun).has(2), [...cadence(free.begun)].join(' '))
})

test('a cost of 31.84 ms at 120 Hz after an opening of 37 ms comes to every fourth refresh within a window', () => {
  const control = createScaleControl(undefined)
  // The opening's images, shown: 38 ms with the margin fit five refreshes.
  let { at } = run(control, 4, () => 37)
  assert.deepEqual(cadence(run(control, 0.5, () => 37, at).begun), new Set([5]), 'opening')
  // 32.84 ms with the margin fit four (33.33 ms): reached within a window of the cost settling.
  at = run(control, 2.2, () => 31.84, at).at
  assert.deepEqual(cadence(run(control, 2, () => 31.84, at).begun), new Set([4]))
})

test('so at 60 Hz and at 144 Hz: a heavier opening never holds the play one refresh slower', () => {
  // At 60 Hz 32.84 ms fit two refreshes (33.3 ms), at 144 Hz 34.2 ms fit five (34.7 ms); the
  // opening's 38 ms fit three and six. One margin under, never two.
  for (const [hz, cost, paced] of [
    [60, 31.84, 2],
    [144, 33.2, 5],
  ] as const) {
    const period = 1000 / hz,
      page = { period },
      control = createScaleControl(undefined)
    let { at } = run(control, 4.5, () => 37, undefined, page)
    at = run(control, 2.2, () => cost, at, page).at
    const steady = intervals(run(control, 2, () => cost, at, page).begun, period)
    assert.deepEqual(new Set(steady), new Set([paced]), `${hz} Hz`)
  }
})

test('images withheld while the view loads pace nothing: the play is paced by its own cost', () => {
  const control = createScaleControl(undefined)
  const opening = run(control, 4, () => 37, undefined, { withheld: true })
  // Never slowed to the five refreshes the opening fits: drawn as the device takes them, past the
  // few images the opening's queue spaces…
  const start = run(control, 1.5, () => 31.84, opening.at)
  const play = cadence(start.begun.slice(4))
  assert.ok(!play.has(5), [...play].join(' '))
  // …until the play's own window paces it at four.
  const { at } = run(control, 1, () => 31.84, start.at)
  assert.deepEqual(cadence(run(control, 2, () => 31.84, at).begun), new Set([4]))
})

test('a cost that rises is followed within a window, in one step', () => {
  const control = createScaleControl(undefined)
  const settled = run(control, 5, () => 22)
  // 41 ms with the margin: five refreshes, reached within a second, never through four.
  const risen = run(control, 1, () => 40, settled.at)
  assert.deepEqual(cadence(run(control, 1, () => 40, risen.at).begun), new Set([5]))
})

test('a burst of heavy costs spaces the frames 50 ms apart at most, and the pace comes back after it', () => {
  // On the pace alone: 2.2 s of light frames on time at every refresh, then late frames 50 ms apart
  // whose costs are 150 ms — they fit 19 refreshes, a gap of 158 ms, which a pause (`PAUSE_MS`)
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
  assert.ok(pace.interval > 1 && pace.interval <= 6, `slowed to ${pace.interval}: 50 ms at most`)
  for (const end = now + 5000; now < end;) frame(pace.interval * HZ120, 5)
  assert.equal(pace.interval, 1, 'back at every refresh')
})

test('a cost that falls is followed within a window, as its mean falls', () => {
  const control = createScaleControl(undefined)
  const slow = run(control, 5, () => 30)
  assert.deepEqual(cadence(run(control, 1, () => 30, slow.at).begun), new Set([4]))
  const fallen = run(control, 2.2, () => 5, slow.at)
  assert.deepEqual(cadence(run(control, 1, () => 5, fallen.at).begun), new Set([1]))
})

test('a cost a margin under three refreshes comes back to them; one of exactly three keeps its margin', () => {
  // 24 ms and the margin are three refreshes at 120 Hz to the bit: every third refresh.
  const under = createScaleControl(undefined)
  let { at } = run(under, 5, () => 30)
  at = run(under, 2.5, () => 24, at).at
  assert.deepEqual(cadence(run(under, 2, () => 24, at).begun), new Set([3]))
  // 25 ms leave no margin in three: every fourth.
  const exact = createScaleControl(undefined)
  at = run(exact, 5, () => 30).at
  at = run(exact, 2.5, () => 25, at).at
  assert.deepEqual(cadence(run(exact, 2, () => 25, at).begun), new Set([4]))
})

test('a cost swaying 0.3 ms about the margin under three refreshes comes to them and never sways back', () => {
  const control = createScaleControl(undefined)
  const { at } = run(control, 5, () => 30)
  // 24 ± 0.3 ms over five seconds: the window's mean crosses three refreshes less the margin.
  const sway = (k: number) => 24 + 0.3 * Math.sin((2 * Math.PI * k * HZ120) / 5000)
  const begun = intervals(run(control, 12, sway, at).begun)
  const third = begun.indexOf(3)
  assert.ok(third >= 0, 'it comes to every third refresh')
  assert.deepEqual(new Set(begun.slice(third)), new Set([3]), 'and stays there')
})

test('paced at five, images of 3.8 to 4.1 refreshes are each shown at their slot, never one early', () => {
  const control = createScaleControl(undefined)
  // 31.7 and 34.2 ms in turn: 33.95 ms with the margin fit five refreshes; one image in two ends
  // in the fourth, which its own submit would show there, four then six after the images around it.
  let images = 0
  const cost = () => (images++ % 2 ? 34.2 : 31.7)
  const settled = run(control, 3, cost)
  const steady = run(control, 2, cost, settled.at)
  assert.deepEqual(cadence(steady.begun), new Set([5]))
  assert.deepEqual(cadence(steady.shown), new Set([5]), 'each shown five refreshes after the last')
})

test('the pace wants the GPU times of the images while a frame comes late or it paces, else none', () => {
  const control = createScaleControl(undefined)
  let { at } = run(control, 1, () => 5)
  assert.equal(control.pacing, false, 'on time at every refresh: nothing to time')
  at = run(control, 0.5, () => 22, at).at
  assert.equal(control.pacing, true, 'late frames')
  at = run(control, 3, () => 22, at).at
  assert.equal(control.pacing, true, 'paced')
  run(control, 5, () => 5, at)
  assert.equal(control.pacing, false, 'back on time')
})
