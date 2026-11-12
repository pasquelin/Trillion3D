// The loop's automatic frame pace (`framePace.ts`) on a fake display (`cadence.fixture.ts`): a scene
// the device cannot draw on every refresh is begun at a spacing of its cost and its margin, on the
// whole refreshes around it in the evenest order, and each image is shown the refreshes after the
// one before that its frame began after the last one's — the time the world stepped.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createScaleControl } from './scale/scaleControl.ts'
import { HISTORY } from './scale/scaleTargets.ts'
import { HZ120 } from './scale/scaleFit.fixture.ts'
import { imagesPerSecond, intervals, run } from './cadence.fixture.ts'
import { createFramePace, paceCost, paceFrame } from './framePace.ts'

/** The set of the intervals, in refreshes, between the images of `times`. */
const cadence = (times: number[]) => new Set(intervals(times))

/**
 * The images a second the pace shows a GPU cost at, ms, by display: one every cost and margin (1 ms)
 * where every image's work ends within the refreshes it is shown after (`spacingFor`); the whole
 * refreshes it fits where the frame begun a short interval after another would end past them — a
 * cost in the upper part of its refresh interval: 14 ms at 120 Hz, 25 and 43 ms at 60 Hz. The whole
 * pace of 81d82375cd showed `hz / ceil((cost + 1) / period)`: 60, 40, 40, 30, 30, 24, 24, 20, 17.1
 * at 120 Hz and 60, 30, 30, 30, 30, 20, 20, 20, 15 at 60 Hz.
 */
const RATES = [
  [120, [14, 60], [17.5, 54.05], [20, 47.62], [25, 38.46], [31.8, 30], [34, 28.57], [37, 26.32]],
  [120, [43, 22.73], [50, 19.61]],
  [60, [14, 60], [17.5, 54.05], [20, 47.62], [25, 30], [31.8, 30], [34, 28.57], [37, 26.32]],
  [60, [43, 20], [50, 19.61]],
] as const

test('each cost is shown at the images a second its spacing allows, never fewer than whole refreshes showed, every image after the last by the time the world stepped', () => {
  for (const [hz, ...costs] of RATES)
    for (const [cost, rate] of costs) {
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
      const begun = intervals(steady.begun, period)
      assert.deepEqual(intervals(steady.shown, period), begun, `${at}: shown as begun`)
      for (const n of begun)
        assert.ok(
          n === Math.floor(spacing + 1e-9) || n === Math.ceil(spacing - 1e-9),
          `${at}: ${n}`,
        )
      assert.equal(steady.saturated, 0, `${at}: never a third image on the device`)
    }
})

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
  // At 60 Hz 32.84 ms fit two refreshes (33.3 ms), at 144 Hz 34.2 ms fit five (34.7 ms), and the
  // frame begun a refresh after another would end past them: whole spacings, whatever the opening.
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

test('a cost that rises is followed within a second', () => {
  const control = createScaleControl(undefined)
  const settled = run(control, 5, () => 22)
  // 41 ms with the margin: five refreshes, the frame begun four after another ending past five.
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
