// The loop's automatic frame pace (`framePace.ts`) on a fake display (`cadence.fixture.ts`): a scene
// the device cannot draw on every refresh is begun every fewest whole refreshes its cost and its
// margin fit, every interval the same, and each image is shown the refreshes after the one before
// that its frame began after the last one's — the time the world stepped.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createScaleControl } from './scale/scaleControl.ts'
import { HISTORY } from './scale/scaleTargets.ts'
import { HZ120 } from './scale/scaleFit.fixture.ts'
import { cadence, delaysOf, imagesPerSecond, intervals, run } from './cadence.fixture.ts'

/**
 * The images a second the pace shows a GPU cost at, ms, by display, and the refreshes each image is
 * shown after its frame began: one image every fewest whole refreshes the cost and its margin (1 ms)
 * fit, `hz / ceil((cost + 1) / period)`, every interval the same, each shown that many refreshes on
 * where no script comes before its work (`framePaceLaw.ts`). A fraction of refreshes — two and three
 * in turn — showed more images a second at an uneven rhythm, its short intervals under the device's
 * time: each image costlier than them late, the cadence paying it with a longer gap.
 */
const RATES = [
  [120, [14, 60, 2], [17.5, 40, 3], [20, 40, 3], [25, 30, 4], [31.8, 30, 4]],
  [120, [34, 24, 5], [37, 24, 5], [43, 20, 6], [50, 17.14, 7]],
  [60, [14, 60, 1], [17.5, 30, 2], [20, 30, 2], [25, 30, 2], [31.8, 30, 2]],
  [60, [34, 20, 3], [37, 20, 3], [43, 20, 3], [50, 15, 4]],
] as const

test('each cost is begun every fewest whole refreshes its every image fits, every interval the same, every image after the last by the time the world stepped', () => {
  for (const [hz, ...costs] of RATES)
    for (const [cost, rate, delay] of costs) {
      const period = 1000 / hz,
        page = { period },
        control = createScaleControl(undefined)
      const settled = run(control, 5, () => cost, undefined, page)
      const steady = run(control, 3, () => cost, settled.at, page)
      const shown = imagesPerSecond(steady.begun),
        spacing = hz / rate
      const at = `${cost} ms at ${hz} Hz: ${shown} a second`
      assert.ok(Math.abs(shown / rate - 1) < 0.015, `${at}, ${rate} asked`)
      const begun = intervals(steady.begun, period)
      assert.deepEqual(intervals(steady.shown, period), begun, `${at}: shown as begun`)
      const delays = new Set(delaysOf(steady, period))
      assert.deepEqual(delays, new Set([delay]), `${at}: each shown ${delay} on`)
      assert.deepEqual(new Set(begun), new Set([Math.round(spacing)]), `${at}: ${begun.join('')}`)
      assert.equal(steady.saturated, 0, `${at}: never a third image on the device`)
    }
})

test('a scene the GPU draws in 22 ms at 120 Hz is begun every third refresh, never two and three in turn, each image shown three on', () => {
  const control = createScaleControl(undefined)
  // The pace judges two seconds of frames, slows, then judges two more: settled within five.
  const settled = run(control, 5, () => 22)
  const steady = run(control, 2, () => 22, settled.at)
  assert.deepEqual(cadence(steady.begun), new Set([3]))
  assert.ok(Math.abs(imagesPerSecond(steady.begun) - 40) < 0.5, 'the 40 of three')
  assert.deepEqual(intervals(steady.shown), intervals(steady.begun), 'shown as begun')
  assert.deepEqual(new Set(delaysOf(steady)), new Set([3]), 'each shown three refreshes on')
})

test('a scene drawn within a refresh is drawn on every refresh', () => {
  const control = createScaleControl(undefined)
  const settled = run(control, 3, () => 5)
  assert.deepEqual(cadence(run(control, 2, () => 5, settled.at).shown), new Set([1]))
})

test('a frame a hair under three refreshes keeps its margin: begun every fourth refresh', () => {
  const control = createScaleControl(undefined)
  const settled = run(control, 3, () => 24.5)
  const steady = run(control, 2, () => 24.5, settled.at)
  // 25.5 ms with the margin passes three refreshes (25 ms).
  assert.deepEqual(cadence(steady.begun), new Set([4]))
  assert.ok(Math.abs(imagesPerSecond(steady.begun) - 30) < 0.5)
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
  // 17.5 ms at 120 Hz: every third refresh at their slot and placed over alike.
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

test('an automatic scale whose least fits no refresh takes the cadence the pace holds there, then rises to fill it, and keeps it for a lighter scene a small step cannot bring under a refresh', () => {
  const control = createScaleControl('auto')
  // 40 ms at full scale: the scale goes down to fit a refresh, to its least, 10 ms — two refreshes
  // with the margin. The pace's two refreshes are its aim then, 16.7 ms, 15 with the heuristic's
  // headroom: the scale rises to √(15 / 40).
  const heavy = run(control, 6, (_, s) => 40 * s * s, undefined, { steer: true })
  const two = Math.sqrt((2 * HZ120 * 0.9) / 40)
  assert.ok(control.wanted() <= two + 1e-12, `${control.wanted()} fills ${two}`)
  assert.ok(control.wanted() >= two / 1.02 ** 2, `${control.wanted()} near ${two}`)
  assert.equal(control.presentsAfter, 1, 'each image two on')
  assert.deepEqual(cadence(heavy.begun.slice(-30)), new Set([2]))
  // 20 ms at full scale, 7.5 there: with the margin past a refresh. Two refreshes kept, the scale
  // risen to √(15 / 20), under its most: no step tried — a refresh would ask half its pixels.
  const later = run(control, 6, (_, s) => 20 * s * s, heavy.at, { steer: true })
  const steady = run(control, 2, (_, s) => 20 * s * s, later.at, { steer: true })
  const lighter = Math.sqrt((2 * HZ120 * 0.9) / 20)
  assert.ok(control.wanted() <= lighter + 1e-12, `${control.wanted()} fills ${lighter}`)
  assert.ok(control.wanted() >= lighter / 1.02 ** 2, `${control.wanted()} near ${lighter}`)
  assert.deepEqual(cadence(steady.begun), new Set([2]))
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
  // The opening's images, shown: 38 ms with the margin, every fifth refresh.
  let { at } = run(control, 4, () => 37)
  assert.deepEqual(cadence(run(control, 0.5, () => 37, at).begun), new Set([5]), 'opening')
  // 32.84 ms with the margin fit four (33.33 ms): reached within a window of the cost settling and
  // the half second a better schedule is held before it is taken.
  at = run(control, 3, () => 31.84, at).at
  assert.deepEqual(cadence(run(control, 2, () => 31.84, at).begun), new Set([4]))
})

test('so at 60 Hz and at 144 Hz: a heavier opening never holds the play one refresh slower', () => {
  // At 60 Hz 32.84 ms fit two refreshes (33.3 ms), at 144 Hz 34.2 ms fit five (34.7 ms): whole
  // cadences, whatever the opening.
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

test('images of 3.8 to 4.1 refreshes in turn are begun every fifth refresh, the costlier fitting no four, each shown the refreshes after the last their frame began after it', () => {
  const control = createScaleControl(undefined)
  // 31.7 and 34.2 ms in turn: one image in two ends past its fourth refresh.
  let images = 0
  const cost = () => (images++ % 2 ? 34.2 : 31.7)
  const settled = run(control, 3, cost)
  const steady = run(control, 2, cost, settled.at)
  assert.deepEqual(cadence(steady.begun), new Set([5]))
  assert.deepEqual(intervals(steady.shown), intervals(steady.begun), 'shown as begun')
})

test('costs that sway from frame to frame are spaced by their spread, never by their mean alone', () => {
  const control = createScaleControl(undefined)
  // 12 and 23 ms in turn, 17.5 on average: their mean fits two refreshes and its margin, a 23-ms
  // image does not — two refreshes after another, it would end past its slot. Read at their high:
  // every third refresh, each image three on, 40 a second.
  let images = 0
  const cost = () => (images++ % 2 ? 23 : 12)
  const settled = run(control, 5, cost)
  const steady = run(control, 2, cost, settled.at)
  assert.deepEqual(cadence(steady.begun), new Set([3]))
  assert.ok(Math.abs(imagesPerSecond(steady.begun) - 40) < 0.7, `${imagesPerSecond(steady.begun)}`)
  assert.deepEqual(new Set(delaysOf(steady)), new Set([3]), 'each shown three on')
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
