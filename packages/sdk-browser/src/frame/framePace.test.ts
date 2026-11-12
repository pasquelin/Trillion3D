// The loop's automatic frame pace (`framePace.ts`) on a fake display (`cadence.fixture.ts`): a scene
// the device cannot draw on every refresh is begun at a spacing of its cost and its margin, on the
// whole refreshes around it in the evenest order, and each image is shown the refreshes after the
// one before that its frame began after the last one's — the time the world stepped.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createScaleControl } from './scale/scaleControl.ts'
import { HISTORY } from './scale/scaleTargets.ts'
import { HZ120 } from './scale/scaleFit.fixture.ts'
import { cadence, imagesPerSecond, intervals, run } from './cadence.fixture.ts'

/** The refreshes of `period` ms each image of a run is shown after its frame began. */
const delaysOf = ({ begun, shown }: { begun: number[]; shown: number[] }, period = HZ120) =>
  shown.map((when, i) => Math.round((when - begun[i]) / period))

/**
 * The images a second the pace shows a GPU cost at, ms, by display, and the refreshes each image is
 * shown after its frame began: one image every cost and margin (1 ms), shown `ceil(spacing)`
 * refreshes on where every image's work ends within them (`spacingFor`); a refresh later where the
 * frame begun a short interval after another would end past them — a cost in the upper part of its
 * refresh interval: 14 ms at 120 Hz, 25 and 43 ms at 60 Hz, that frame holding its submit till the
 * last image's present. Every row at 95 % of `1000 / (cost + 1)` at least, but 14 ms at 60 Hz,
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

test('a frame a hair under three refreshes keeps its margin: begun three refreshes apart, four now and then', () => {
  const control = createScaleControl(undefined)
  const settled = run(control, 3, () => 24.5)
  const steady = run(control, 2, () => 24.5, settled.at)
  assert.deepEqual(cadence(steady.begun), new Set([3, 4]))
  // 25.5 ms a frame: 39.2 a second, where every fourth refresh showed 30.
  assert.ok(Math.abs(imagesPerSecond(steady.begun) - 1000 / 25.5) < 0.5)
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

/** `low` and up to `width` more, spread evenly over the refreshes `k` (the golden ratio's
 *  turns). */
const spread = (k: number, low: number, width: number) => low + width * ((k * 0.618034) % 1)

/** A light scene at 120 Hz behind a CPU lead of 6 ms: 5 to 7 ms of script and 7.83 to 8.83 ms of
 *  GPU a frame. Begun a refresh after another, a frame's work read high would end past two
 *  refreshes — the whole pace's 60 a second before. */
const leadCpu = (k: number) => spread(k, 5, 2),
  lightGpu = (k: number) => spread(k + 7, 7.83, 1)

test('a light scene behind a CPU lead of 6 ms at 120 Hz is shown at one image every GPU time and margin, its frames sent at the slot while their CPU time is spent', () => {
  const control = createScaleControl(undefined),
    cpu = leadCpu,
    gpu = lightGpu
  const settled = run(control, 6, gpu, undefined, { cpu })
  const steady = run(control, 3, gpu, settled.at, { cpu })
  const rate = imagesPerSecond(steady.begun)
  // The bound: the CPU time read high and the margin within a refresh, 7.33 ms at 120 Hz.
  assert.ok(rate >= (0.95 * 1000) / (8.33 + 1), `${rate} a second, 107 asked`)
  assert.deepEqual(cadence(steady.begun), new Set([1, 2]))
  assert.deepEqual(intervals(steady.shown), intervals(steady.begun), 'shown as begun')
  assert.deepEqual(new Set(delaysOf(steady)), new Set([3]), 'each shown three refreshes on')
})

test('beside a view the loop draws too, the images go back to the whole refreshes at the same delay, none shown before its slot', () => {
  // The light scene, paced at its fraction a refresh later; from 7.5 s a view drawn beside it,
  // whose image would go to the device ahead of a frame holding its submit: two refreshes apart,
  // each image still shown three on, its present on the next frame's tick, no submit held.
  const control = createScaleControl(undefined),
    beside = Math.round(7500 / HZ120)
  const ran = run(control, 10, lightGpu, undefined, { cpu: leadCpu, beside })
  const from = ran.begun.findIndex((when) => when >= 6000),
    to = ran.begun.findIndex((when) => when >= beside * HZ120)
  assert.deepEqual(new Set(delaysOf(ran).slice(from)), new Set([3]), 'three refreshes on')
  assert.deepEqual(cadence(ran.begun.slice(from, to)), new Set([1, 2]), 'alone: its fraction')
  assert.deepEqual(cadence(ran.begun.slice(to)), new Set([2]), 'beside it: every other refresh')
})

/**
 * The three loads of the vehicle cadence proof on a 120 Hz display (`tests/gpu/frame`, 228df4c30a:
 * GPU 8.87, 17.99 and 32.74 ms behind 7.18, 7.41 and 6.33 ms of script), each script time swaying
 * 1.5 ms either way: the spacing, the refreshes each image is shown after, and the least images a
 * second, by the bound that holds it. A script time read high and its margin past a refresh begins
 * no frame a refresh after another: the light load is every other refresh, its CPU and GPU times
 * past two, so each image three on. The middle one holds its frames' submits past a 9-ms script
 * (`spacingFor`, a refresh or the script time, the later); the heavy one too.
 */
const LOADS = [
  { gpu: 8.87, cpu: 7.18, spacing: [2, 2], delay: 3, rate: 60 },
  { gpu: 17.99, cpu: 7.41, spacing: [2, 3], delay: 4, rate: 0.95 * (1000 / 18.99) },
  { gpu: 32.74, cpu: 6.33, spacing: [4, 5], delay: 6, rate: 0.95 * (1000 / 33.74) },
] as const

test('the proof’s three loads behind a script time that sways 1.5 ms either way are each shown at one delay, two whole refreshes apart at most, at the rate their bound allows', () => {
  for (const { gpu, cpu, spacing, delay, rate } of LOADS) {
    const control = createScaleControl(undefined),
      page = { cpu: (k: number) => spread(k, cpu - 1.5, 3) },
      at = `${gpu} ms of GPU behind ${cpu} ms of script`
    const settled = run(control, 7, () => gpu, undefined, page)
    const steady = run(control, 3, () => gpu, settled.at, page)
    assert.deepEqual(new Set(delaysOf(steady)), new Set([delay]), `${at}: each shown ${delay} on`)
    for (const n of cadence(steady.begun))
      assert.ok(n >= spacing[0] && n <= spacing[1], `${at}: ${n} refreshes apart`)
    assert.deepEqual(intervals(steady.shown), intervals(steady.begun), `${at}: shown as begun`)
    const shown = imagesPerSecond(steady.begun)
    assert.ok(shown >= rate - 0.5, `${at}: ${shown} a second, ${rate} the bound's`)
  }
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
  // 10 ms at the scale's least: spaced by 11 ms, one or two refreshes. Then a scene the resolution
  // fits above its least, a little under a refresh — a cost the pace, judging it alone, would space.
  const heavy = run(control, 4, (_, s) => 40 * s * s, undefined, { steer: true })
  assert.equal(control.wanted(), control.bounds.min)
  assert.equal(control.presentsAfter, 1, 'paced at the least scale')
  const last = [...cadence(heavy.begun.slice(-30))]
  assert.ok(
    last.every((n) => n === 1 || n === 2),
    last.join(' '),
  )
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

test('a cost of 31.84 ms at 120 Hz after an opening of 37 ms comes to every fourth refresh within a window', () => {
  const control = createScaleControl(undefined)
  // The opening's images, shown: 38 ms with the margin, spaced by four refreshes and five.
  let { at } = run(control, 4, () => 37)
  assert.deepEqual(cadence(run(control, 0.5, () => 37, at).begun), new Set([4, 5]), 'opening')
  // 32.84 ms with the margin fit four (33.33 ms): reached within a window of the cost settling.
  at = run(control, 2.2, () => 31.84, at).at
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
    at = run(control, 2.2, () => cost, at, page).at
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
  // two after another would end 26.3 ms on, past three refreshes. Read at their spread: three.
  let images = 0
  const cost = () => (images++ % 2 ? 23 : 12)
  const settled = run(control, 5, cost)
  const steady = run(control, 2, cost, settled.at)
  assert.deepEqual(cadence(steady.begun), new Set([3]))
  assert.deepEqual(intervals(steady.shown), intervals(steady.begun), 'shown as begun')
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
