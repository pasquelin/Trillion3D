// The pace never stuck a cadence low (`framePaceJudge.ts` `refuse`, `opening`): the measured charts'
// 20 to 22 ms behind 2.4 ms of script at 120 Hz — three refreshes, 40 images a second — after a
// passing load made its frames late, after one heavy image, after a real rise and a real fall, and
// from a page's first images; a schedule that fails for good tried again at waits that double; and
// a cost that sits about the edge between two cadences changing them once a window at most.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createScaleControl } from './scale/scaleControl.ts'
import { HZ120 } from './scale/scaleFit.fixture.ts'
import { delaysOf, intervals, run, spread } from './cadence.fixture.ts'
import { createFramePace, paceCost, paceFrame } from './framePace.ts'
import { SAMPLE_MS } from './framePaceWindow.ts'

/** The measured charts' script before each submit, ms. */
const CPU_MS = 2.4
/** 20 to 22 ms of GPU time, spread over the refreshes; 30 to 32 after a rise. */
const charts = (k: number) => spread(k, 20, 2)
const risen = (k: number) => spread(k, 30, 2)
/** The page: the charts' script, and the device's own time of each present at its slot, untimed. */
const page = (present = 0) => ({ cpu: () => CPU_MS, present })

/** The refreshes between the frames begun from `from` ms on of a run started at `start` ms. */
const after = (begun: number[], start: number, from: number) =>
  intervals(begun.filter((when) => when >= start + from))

test('20 to 22 ms behind 2.4 ms of script at 120 Hz is begun every third refresh, each image three on: 40 a second', () => {
  const control = createScaleControl(undefined)
  const { at } = run(control, 4, charts, undefined, page())
  const steady = run(control, 3, charts, at, page())
  assert.deepEqual(new Set(intervals(steady.begun)), new Set([3]))
  // Three refreshes at delay 3, taken by the opening on its first three costs — their high, the
  // second costliest, leaves the margin —, are kept while the costs hold them with no margin but the
  // present (`framePaceLaw.ts` `holds`): 2.4 ms of script and 22 ms read high end 0.6 ms before the
  // third refresh. Taken anew the margin, 1 ms, would put each image a refresh later; a later delay
  // at the same cadence shows no more images, so the delay never turns to it (`framePaceTurn.ts`).
  assert.deepEqual(new Set(delaysOf(steady)), new Set([3]))
})

test('a passing load that made its frames late — device work no timer reads — never holds the pace a cadence low: every third refresh again a window after it', () => {
  // 12 ms of untimed device work an image for 1.5 s: 33 ms a frame on the device, past three
  // refreshes, its frames late though the costs read that three hold. Refused, the cadence of
  // four refreshes holds them; tried again a window on, three holds once the load passed — where
  // it was refused till the costs read lower, which the same costs never do: four for good.
  const control = createScaleControl(undefined)
  let { at } = run(control, 4, charts, undefined, page())
  at = run(control, 1.5, charts, at, page(12)).at
  const start = at.refresh * HZ120,
    back = run(control, 6, charts, at, page())
  assert.deepEqual(new Set(after(back.begun, start, 3000)), new Set([3]))
})

test('one image of 60 ms among 20 to 22 at 120 Hz moves no cadence: every third refresh a second after it, each image at its delay', () => {
  const control = createScaleControl(undefined)
  const { at } = run(control, 4, charts, undefined, page())
  const before = control.presentsAfter,
    start = at.refresh * HZ120
  let frames = 0
  const ran = run(control, 3, (k) => (frames++ === 12 ? 60 : charts(k)), at, page())
  assert.deepEqual(new Set(after(ran.begun, start, 1000)), new Set([3]))
  assert.equal(control.presentsAfter, before, 'its delay')
})

test('a real rise from 20–22 to 30–32 ms at 120 Hz is followed within 1.25 s to every fourth refresh, and the fall back to every third within 2.5 s', () => {
  const control = createScaleControl(undefined)
  const { at } = run(control, 4, charts, undefined, page())
  let start = at.refresh * HZ120
  const rise = run(control, 4, risen, at, page())
  assert.deepEqual(new Set(after(rise.begun, start, 1250)), new Set([4]), 'risen')
  start = rise.at.refresh * HZ120
  const fall = run(control, 4, charts, rise.at, page())
  assert.deepEqual(new Set(after(fall.begun, start, 2500)), new Set([3]), 'fallen')
})

// Played on the pace alone: through the render scale's control, one image timed in sixty reads the
// timer silent sixteen images on (`HISTORY`, `scale/scaleTick.ts`) and puts the pace back at every
// refresh once a second, where the engine times one in twelve and the next (`prepare/timing.ts`),
// and the rise's own first two images are timed, their costs read two images in.
test('a rise whose frames come late before a cost of it is read settles at the cadence its costs hold, never a cadence below: 14 to 22 ms at 120 Hz, no cost of 22 filed for a second, every third refresh', () => {
  // At two refreshes the 22-ms frames come late — each begun once the device ran the last, three
  // refreshes apart — for a second before a cost of theirs is filed: the schedules they fail are
  // refused, then the costs take three refreshes. The frames late at two refreshes are not those of
  // three — counted with them, they would refuse three for four.
  const { pace, frame, clock } = alone(),
    device = Math.ceil(22 / HZ120)
  while (clock.now < 4000) frame(14, 0, clock.frames < 4 ? 1 : 0)
  assert.equal(pace.spacing, 2, '14 ms: two refreshes')
  const rose = clock.now,
    held = new Set<number>()
  while (clock.now < rose + 5000) {
    frame(22, 0, Math.max(0, device - pace.interval), clock.now >= rose + 1000 && timed(clock))
    if (clock.now >= rose + 2500) held.add(pace.spacing)
  }
  assert.deepEqual(held, new Set([3]))
})

test("a page's first images after its load are begun at the cadence their first costs hold, never on the device's admission alone", () => {
  // Withheld while the view loads, its images pace nothing; shown, three costs read every third
  // refresh — where the loop ran two images on the device, begun two and three refreshes apart,
  // till the window filled two seconds on.
  const control = createScaleControl(undefined)
  const { at } = run(control, 1, charts, undefined, { ...page(), withheld: true })
  const shown = run(control, 2, charts, at, page())
  assert.deepEqual(new Set(intervals(shown.begun.slice(8))), new Set([3]))
})

/** Whether the frame the clock is at is one the engine times: one in twelve and the next
 *  (`prepare/timing.ts`). */
const timed = (clock: { frames: number }) => clock.frames % 12 < 2

/** The pace alone at 120 Hz: each frame begun its interval after the last, `late` refreshes later,
 *  its cost filed as it is drawn where it is `filed`; each change of its schedule, and when. */
function alone() {
  const pace = createFramePace(),
    changes: { at: number; spacing: number; late: boolean }[] = [],
    clock = { now: 0, frames: 0 }
  const frame = (gpu: number, cpu: number, late = 0, filed = true) => {
    const spans = pace.interval,
      gap = (spans + late) * HZ120
    clock.now += gap
    clock.frames++
    if (filed) paceCost(pace, clock.now, gpu, cpu)
    paceFrame(pace, clock.now, gap, HZ120, spans, cpu)
    const last = changes.at(-1)
    if (!last || last.spacing !== pace.spacing || last.late !== pace.late)
      changes.push({ at: clock.now, spacing: pace.spacing, late: pace.late })
  }
  return { pace, frame, changes, clock }
}

test('a schedule that fails for good is tried again at waits that double: 2, 4, 8 s', () => {
  // 14.5 ms behind 2.2 ms of script: two refreshes, each image a refresh later. Every third frame
  // at two refreshes comes a refresh late, whatever the costs read: refused, three refreshes, then
  // two again once the wait ran — a window, then twice the last while the refusal stands.
  const { pace, frame, changes, clock } = alone()
  while (clock.now < 30000)
    frame(14.5, 2.2, pace.spacing === 1 || (pace.spacing === 2 && clock.frames % 3 === 2) ? 1 : 0)
  // From every refresh, the opening's two; then each refusal's three and each try's two.
  assert.deepEqual(
    changes.map(({ spacing, late }) => `${spacing}${late ? ' late' : ''}`),
    ['1', '2 late', '3', '2 late', '3', '2 late', '3', '2 late', '3'],
  )
  for (let n = 2; n + 1 < changes.length; n += 2) {
    const waited = changes[n + 1].at - changes[n].at,
      wait = SAMPLE_MS * 2 ** ((n - 2) / 2)
    assert.ok(waited >= wait && waited < wait + 100, `try ${n / 2}: ${waited} ms, ${wait}`)
  }
})

/** −1 to 1, spread evenly over the frames: the golden ratio's turns. */
const evenly = (i: number) => 2 * ((i * 0.618034) % 1) - 1

/** The spacings `changes` took from `from` ms on, each with the time since the one before. */
const cadenceChanges = (changes: { at: number; spacing: number }[], from: number) =>
  changes
    .filter(({ at }, i) => at >= from && i > 0 && changes[i - 1].spacing !== changes[i].spacing)
    .map(({ at }, i, list) => (i ? at - list[i - 1].at : Infinity))

test('a cost that sits just under and just over the edge between three and four refreshes changes the cadence once a window at most, and a real rise is followed at once', () => {
  // At 120 Hz three refreshes are taken where the costs' mean and the margin fit them (24 ms) and
  // kept while it fits them with no margin but the present (24.75 ms): a band a cost swaying within
  // it never crosses twice, and a window (two seconds) whose mean a sway shorter than it moves
  // little. Each series 20 s, from three refreshes (22 ms) or four (30 ms).
  const series: [string, number, (i: number) => number][] = [
    ['24 ± 0.3 ms from four', 30, (i) => 24 + 0.3 * evenly(i)],
    ['24.75 ± 0.3 ms from three', 22, (i) => 24.75 + 0.3 * evenly(i)],
    ['23.4 and 25.2 ms in turn every 0.75 s from three', 22, (i) => (i % 60 < 30 ? 23.4 : 25.2)],
  ]
  for (const [name, from, cost] of series) {
    const { frame, changes, clock } = alone()
    while (clock.now < 4000) frame(from, 0, clock.frames < 4 ? 1 : 0)
    const begin = clock.now
    for (let i = 0; clock.now < begin + 20000; i++) frame(cost(i), 0)
    const apart = cadenceChanges(changes, begin)
    assert.ok(
      apart.every((ms) => ms >= SAMPLE_MS),
      `${name}: changes ${apart.map(Math.round).join(' ')} ms apart`,
    )
  }
  // 22 ms rising to 28: three refreshes no longer hold it with no margin — four, within a second.
  const { pace, frame, clock } = alone()
  while (clock.now < 4000) frame(22, 0, clock.frames < 4 ? 1 : 0)
  assert.equal(pace.spacing, 3)
  const rose = clock.now
  while (pace.spacing === 3 && clock.now < rose + 3000) frame(28, 0)
  const spacing: number = pace.spacing
  assert.ok(spacing === 4 && clock.now - rose <= 1250, `${clock.now - rose} ms`)
})
