// The default fraction's guard takes the rate first (`scaleGuard.ts`): the fewest whole refreshes
// the image at half the display holds — never fewer pixels for a faster rate —, then the largest
// image that holds it, under the fraction or past it; under half the display only to hold 30 a
// second. On the boss's street, 27 ms at the default fraction of a 2840×2020 buffer took four
// refreshes of 120 Hz, 30 a second, the device idle 6 ms of each image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createScaleControl } from './scaleControl.ts'
import { renderScaleBounds } from './renderScaleOption.ts'
import { HZ120, simulate } from './scaleFit.fixture.ts'

/** The boss's drawing buffer, 1420×1010 at a density of 2, and its default fraction, 0.540. */
const WIDTH = 2840,
  HEIGHT = 2020,
  MAX = renderScaleBounds(undefined, WIDTH * HEIGHT).max

/** The scale `rung` sixty-fourths of the default fraction under it — above it where negative —,
 *  as the guard draws it. */
const at = (rung: number) => MAX * (1 - rung / 64)

/** Whether `ms` is `expected` within a rounding. */
const near = (ms: number | null, expected: number) => Math.abs(ms! - expected) < 1e-9

/** The guard of the 2840×2020 buffer, its refresh measured on a second of light images at 120 Hz;
 *  then `frames` frames of `ms` of GPU at the default fraction, going as its area, beside `beside`
 *  ms of work outside the images, which the control is told five times: each frame's scale and
 *  refreshes, and when it began, ms after the first. */
function street(frames: number, ms: number, beside: number) {
  const control = createScaleControl(undefined),
    scene = { ms: 2 },
    clock = { now: 0, frame: 0 }
  control.fit(WIDTH, HEIGHT)
  const device = { gpu: (s: number) => scene.ms * (s / MAX) ** 2, other: () => beside }
  simulate(control, 120, device, clock)
  scene.ms = ms
  for (let k = 0; k < 5; k++) control.between(beside)
  const run = simulate(control, frames, device, clock)
  let from = 0
  const began = run.shown.map((n) => (from += n * HZ120) - n * HZ120),
    steps = run.scales.flatMap((s, i) => (i > 0 && s !== run.scales[i - 1] ? [i] : []))
  return { control, ...run, began, steps }
}

test("the boss's street: 27 ms at the default fraction is 23.1 at half the display, three refreshes — one sixteenth down, 40 a second, 1.3 ms of the slot left", () => {
  // Beside 0.35 ms of work outside the images and a present: 0.6. Three refreshes' target, 25 ms
  // less 0.6 and the timer's grain of sway, 24.3: one sixteenth down draws 23.73; a sixty-fourth
  // back, 24.53, past the room.
  const run = street(400, 27, 0.35)
  assert.equal(run.steps.length, 1, `steps at ${run.steps}`)
  assert.equal(run.control.wanted(), at(4))
  assert.deepEqual(new Set(run.shown.slice(0, run.steps[0])), new Set([4]), 'before: 30 a second')
  assert.deepEqual(new Set(run.shown.slice(run.steps[0])), new Set([3]), 'after: 40 a second')
  const budget = run.control.budgetMs!,
    left = budget - 27 * (60 / 64) ** 2
  assert.ok(near(budget, 3 * HZ120), `the budget three refreshes: ${budget}`)
  assert.ok(left > 1 && left < 2, `${left} ms of the slot left`)
})

test('a faster rate never takes the image under half the display: the step down stops at it', () => {
  // 28 ms at the default fraction: 24.0 at half the display, three refreshes. One sixteenth down
  // draws 24.61, past the 24.3-ms target; two would draw 21.4 at 0.47 of the display — the step
  // stops at half of it, 23.99, under the target.
  const run = street(400, 28, 0.35)
  assert.equal(run.control.wanted(), 0.5)
  assert.deepEqual(new Set(run.shown.slice(run.steps[0])), new Set([3]), '40 a second')
})

test('the lake: 50 ms at the default fraction holds no faster rate than 30 a second at half the display; under it to hold 30, then back up by sixty-fourths', () => {
  // 42.8 ms at half the display: six refreshes, past four, the slowest — whose target, 32.63 ms,
  // a quarter down holds (28.1 ms at 0.41 of the display). Four seconds on, three sixty-fourths
  // back draw 31.75, under the room.
  const run = street(400, 50, 0.35)
  assert.equal(run.steps.length, 2, `steps at ${run.steps}`)
  const [down, up] = run.steps
  assert.deepEqual([run.scales[down], run.scales[up]], [at(16), at(13)])
  assert.ok(at(16) < 0.5 && at(13) < 0.5)
  assert.ok(run.began[up] - run.began[down] >= 4000, 'back up four seconds on')
  assert.deepEqual(new Set(run.shown.slice(down)), new Set([4]), '30 a second from the step')
})

test("a light view takes its slot's spare past the default fraction once its targets are made there, and comes down to the targets in place", () => {
  // 12 ms at the default fraction: 10.3 at half the display, two refreshes, 60 a second. Their
  // room, 15.87 ms, holds nine sixty-fourths past the fraction (15.61 ms): the targets asked at
  // 0.625 of the display, the step taken once they are made.
  const run = street(600, 12, 0.35),
    { control } = run
  assert.equal(control.wanted(), at(-9))
  assert.equal(control.allocated(), 0.625)
  assert.deepEqual(new Set(run.shown), new Set([2]), '60 a second throughout')
  assert.ok(near(control.budgetMs, 2 * HZ120), `the budget two refreshes: ${control.budgetMs}`)
  // The targets in place made at the fraction again — a memory cap —: the guard comes down to it.
  control.drew(control.wanted(), true, MAX)
  assert.equal(control.wanted(), MAX)
})
