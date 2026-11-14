// The loop's automatic frame pace (`framePace.ts`) on a fake display (`cadence.fixture.ts`): a scene
// the device cannot draw on every refresh is begun at a spacing of its cost and its margin, on the
// whole refreshes around it in the evenest order, and each image is shown the refreshes after the
// one before that its frame began after the last one's — the time the world stepped.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createScaleControl } from './scale/scaleControl.ts'
import { HISTORY } from './scale/scaleTargets.ts'
import { HZ120 } from './scale/scaleFit.fixture.ts'
import { cadence, delaysOf, imagesPerSecond, intervals, run } from './cadence.fixture.ts'

/**
 * The images a second the pace shows a GPU cost at, ms, by display, and the refreshes each image is
 * shown after its frame began: one image every cost and margin (1 ms), shown `ceil(spacing)`
 * refreshes on where every image's work ends within them (`framePaceLaw.ts`); a refresh later
 * where the frame begun a short interval after another would end past them — a cost in the upper
 * part of its refresh interval: 14 ms at 120 Hz, 25 and 43 ms at 60 Hz, that frame holding its
 * submit till the last image's present. Every row at 95 % of `1000 / (cost + 1)` at least, but 14 ms at 60 Hz,
 * bound by the display's 60; 31.8 ms is at its whole spacing, its fraction saving less than the
 * margin (30.49 a second at most). The whole pace of 81d82375cd showed `hz / ceil((cost + 1) /
 * period)`: 60, 40, 40, 30, 30, 24, 24, 20, 17.1 at 120 Hz and 60, 30, 30, 30, 30, 20, 20, 20,
 * 15 at 60 Hz; the pace of 208a7abdd1, the same as these but 60 at 14 ms and 120 Hz, 30 at 25 ms
 * and 20 at 43 ms at 60 Hz, each image shown `ceil(spacing)` refreshes on.
 */
const RATES = [
  [120, [14, 66.67, 3], [17.5, 54.05, 3], [20, 47.62, 3], [25, 38.46, 4], [31.8, 30, 4]],
  [120, [34, 28.57, 5], [37, 26.32, 5], [43, 22.73, 6], [50, 19.61, 7]],
  [60, [14, 60, 1], [17.5, 54.05, 2], [20, 47.62, 2], [25, 38.46, 3], [31.8, 30, 2]],
  [60, [34, 28.57, 3], [37, 26.32, 3], [43, 22.73, 4], [50, 19.61, 4]],
] as const

test('each cost is shown at the images a second its spacing allows, never fewer than whole refreshes showed, every image after the last by the time the world stepped', () => {
  for (const [hz, ...costs] of RATES)
    for (const [cost, rate, delay] of costs) {
      const period = 1000 / hz,
        page = { period },
        control = createScaleControl(undefined)
      const settled = run(control, 5, () => cost, undefined, page)
      const steady = run(control, 3, () => cost, settled.at, page)
      const shown = imagesPerSecond(steady.begun),
        whole = hz / Math.ceil((cost + 1 - 0.0005) / period),
        spacing = hz / rate
      const at = `${cost} ms at ${hz} Hz: ${shown} a second`
      assert.ok(Math.abs(shown / rate - 1) < 0.015, `${at}, ${rate} asked`)
      assert.ok(shown >= whole * 0.995, `${at}, the whole pace's ${whole}`)
      assert.ok(shown >= 0.95 * Math.min(hz, 1000 / (cost + 1)), `${at}, 95 % of the cost's`)
      const begun = intervals(steady.begun, period)
      assert.deepEqual(intervals(steady.shown, period), begun, `${at}: shown as begun`)
      const delays = new Set(delaysOf(steady, period))
      assert.deepEqual(delays, new Set([delay]), `${at}: each shown ${delay} on`)
      for (const n of begun)
        assert.ok(
          n === Math.floor(spacing + 1e-9) || n === Math.ceil(spacing - 1e-9),
          `${at}: ${n}`,
        )
      assert.equal(steady.saturated, 0, `${at}: never a third image on the device`)
    }
})

test('a scene the GPU draws in 22 ms at 120 Hz is begun 23 ms apart, two and three refreshes, each image shown four on', () => {
  const control = createScaleControl(undefined)
  // The pace judges two seconds of frames, slows, then judges two more: settled within five. The
  // frame begun two refreshes after another would end past three: every third refresh before.
  const settled = run(control, 5, () => 22)
  const steady = run(control, 2, () => 22, settled.at)
  assert.deepEqual(cadence(steady.begun), new Set([2, 3]))
  assert.ok(Math.abs(imagesPerSecond(steady.begun) - 1000 / 23) < 0.5, 'not the 40 of three')
  assert.deepEqual(intervals(steady.shown), intervals(steady.begun), 'shown as begun')
  assert.deepEqual(new Set(delaysOf(steady)), new Set([4]), 'each shown four refreshes on')
})

test('a scene drawn within a refresh is drawn on every refresh', () => {
  const control = createScaleControl(undefined)
  const settled = run(control, 3, () => 5)
  assert.deepEqual(cadence(run(control, 2, () => 5, settled.at).shown), new Set([1]))
})

// A whole spacing is weighed on what it gives back (`framePaceLaw.ts` `wholeHolds`): three refreshes
// of 120 Hz, 25 ms, leave 25 − 24.5 − 0.25 (its present) = 0.25 ms a frame, and steady costs owe
// their runs nothing — every image three refreshes apart, 40 a second. The 1 ms a fraction's frame
// is given asked 25.5 ms a frame, three and four refreshes, 39.2 a second.
test('a frame a hair under three refreshes is begun three refreshes apart where they give back what its runs owe', () => {
  const control = createScaleControl(undefined)
  const settled = run(control, 3, () => 24.5)
  const steady = run(control, 2, () => 24.5, settled.at)
  assert.deepEqual(cadence(steady.begun), new Set([3]))
  assert.ok(Math.abs(imagesPerSecond(steady.begun) - 40) < 0.5)
  assert.deepEqual(intervals(steady.shown), intervals(steady.begun), 'shown as begun')
})

test('a main thread that holds each frame two refreshes or so is paced as a slow GPU would be', () => {
  const control = createScaleControl(undefined)
  // 15 then 18 ms of script a frame, 5 of GPU: the frames would begin two and three refreshes apart.
  let frames = 0
  const cpu = () => (frames++ % 2 ? 18 : 15)
  const settled = run(control, 6, () => 5, undefined, { cpu })
  assert.deepEqual(cadence(run(control, 2, () => 5, settled.at, { cpu }).begun), new Set([3]))
})

test('under a view placed over the main canvas, whose images go with their frames, a cost is begun at the whole refreshes above its spacing from the first frame on, each shown as begun', () => {
  // 17.5 ms at 120 Hz: 2.22 refreshes at their slot; placed over, every third refresh.
  const control = createScaleControl(undefined)
  const settled = run(control, 5, () => 17.5)
  const placed = run(control, 2, () => 17.5, settled.at, { slotted: false })
  // From the last image at its slot: the first frame of the placed view's is three refreshes on.
  const begun = [settled.begun.at(-1)!, ...placed.begun]
  assert.deepEqual(cadence(begun), new Set([3]))
  assert.deepEqual(intervals(placed.shown), intervals(placed.begun), 'shown as begun')
  assert.deepEqual(new Set(delaysOf(placed)), new Set([3]), 'each three refreshes on')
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

// 10 ms at the scale's least was spaced by 11 ms at the least, one refresh or two in turn: the
// refresh out of the floor's reach, the controller now aims at the best whole divisor of it the
// floor holds (`scale/scaleAim.ts`) and the image takes that room.
test('a scale the dynamic resolution can still lower is fitted to the refresh, never paced; past the floor’s reach, to two refreshes, paced there', () => {
  const control = createScaleControl('auto')
  // 10 ms at the scale's least: two refreshes, their target 15 ms of 16.7 at √(15/40) of the
  // display, each image shown two on. Then a scene the floor holds the refresh at: back to every
  // refresh, fitted to it above its least — a cost the pace, judging it alone, would space.
  const heavy = run(control, 6, (_, s) => 40 * s * s, undefined, { steer: true })
  assert.ok(Math.abs(control.wanted() - Math.sqrt(3 / 8)) < 1e-9, `${control.wanted()}`)
  assert.equal(control.presentsAfter, 1, 'paced at the aim: shown two refreshes on')
  assert.deepEqual(cadence(heavy.begun.slice(-30)), new Set([2]))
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
  // The device's own admission alone paces it again: two images on it, then one a refresh on.
  const free = run(control, 1, () => 22, at)
  assert.ok(cadence(free.begun).has(2), [...cadence(free.begun)].join(' '))
})

test('a cost of 31.84 ms at 120 Hz after an opening of 37 ms comes to every fourth refresh within 2.5 s', () => {
  const control = createScaleControl(undefined)
  // The opening's images, shown: 38 ms with the margin, spaced by four refreshes and five.
  let { at } = run(control, 4, () => 37)
  assert.deepEqual(cadence(run(control, 0.5, () => 37, at).begun), new Set([4, 5]), 'opening')
  // 32.84 ms with the margin fit four (33.33 ms): reached within a window of the cost settling and
  // the half second a better schedule is held before it is taken.
  at = run(control, 3, () => 31.84, at).at
  assert.deepEqual(cadence(run(control, 2, () => 31.84, at).begun), new Set([4]))
})

test('so at 60 Hz and at 144 Hz: a heavier opening never holds the play one refresh slower', () => {
  // At 60 Hz 32.84 ms fit two refreshes (33.3 ms), at 144 Hz 34.2 ms fit five (34.7 ms), and a
  // fraction under them saves less than the margin: whole spacings, whatever the opening.
  for (const [hz, cost, paced] of [
    [60, 31.84, 2],
    [144, 33.2, 5],
  ] as const) {
    const period = 1000 / hz,
      page = { period },
      control = createScaleControl(undefined)
    let { at } = run(control, 4.5, () => 37, undefined, page)
    at = run(control, 3, () => cost, at, page).at
    const steady = intervals(run(control, 2, () => cost, at, page).begun, period)
    assert.deepEqual(new Set(steady), new Set([paced]), `${hz} Hz`)
  }
})

test('images withheld while the view loads pace nothing: the play is paced by its own cost', () => {
  const control = createScaleControl(undefined)
  const opening = run(control, 4, () => 37, undefined, { withheld: true })
  // Never slowed to the spacing the opening fits: drawn as the device takes them, past the few
  // images the opening's queue spaces…
  const start = run(control, 1.5, () => 31.84, opening.at)
  const play = cadence(start.begun.slice(4))
  assert.ok(!play.has(5), [...play].join(' '))
  // …until the play's own window paces it at four.
  const { at } = run(control, 1, () => 31.84, start.at)
  assert.deepEqual(cadence(run(control, 2, () => 31.84, at).begun), new Set([4]))
})

test('images of 3.8 to 4.1 refreshes in turn are each shown the refreshes after the last their frame began after it', () => {
  const control = createScaleControl(undefined)
  // 31.7 and 34.2 ms in turn: one image in two ends in its fourth refresh, which its own submit
  // would show there, the next a refresh late; the spacing their spread fits is four and a third.
  let images = 0
  const cost = () => (images++ % 2 ? 34.2 : 31.7)
  const settled = run(control, 3, cost)
  const steady = run(control, 2, cost, settled.at)
  assert.deepEqual(cadence(steady.begun), new Set([4, 5]))
  assert.deepEqual(intervals(steady.shown), intervals(steady.begun), 'shown as begun')
})

test('costs that sway from frame to frame are spaced by their spread, never by their mean alone', () => {
  const control = createScaleControl(undefined)
  // 12 and 23 ms in turn, 17.5 on average: spaced 2.22 refreshes as their mean is, a 23-ms image
  // two after another would end 26.3 ms on, past three refreshes. Read at their spread: 2.67
  // refreshes, each image four on, a frame after a short interval holding its submit — 45 a second,
  // where whole three showed 40.
  let images = 0
  const cost = () => (images++ % 2 ? 23 : 12)
  const settled = run(control, 5, cost)
  const steady = run(control, 2, cost, settled.at)
  assert.deepEqual(cadence(steady.begun), new Set([2, 3]))
  assert.ok(Math.abs(imagesPerSecond(steady.begun) - 45) < 0.7, `${imagesPerSecond(steady.begun)}`)
  assert.deepEqual(new Set(delaysOf(steady)), new Set([4]), 'each shown four on')
  assert.deepEqual(intervals(steady.shown), intervals(steady.begun), 'shown as begun')
})

test('the pace wants the GPU times of the images while a frame comes late, it paces, or the loop drew at every refresh for the sample time, else none', () => {
  const control = createScaleControl(undefined)
  let { at } = run(control, 1, () => 5)
  assert.equal(
    control.pacing,
    false,
    'on time at every refresh under the sample time: nothing to time',
  )
  at = run(control, 0.5, () => 22, at).at
  assert.equal(control.pacing, true, 'late frames')
  at = run(control, 3, () => 22, at).at
  assert.equal(control.pacing, true, 'paced')
  run(control, 5, () => 5, at)
  // Its frames begun on time, its images could yet end on either side of a refresh: its costs show
  // it, one image in twelve.
  assert.equal(control.pacing, true, 'back on time, drawing at every refresh')
})
