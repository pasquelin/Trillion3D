// The default fraction's guard (`scaleGuard.ts`): the render scale a page leaves unset was the
// display's default fraction whatever its frames cost — 31.5 ms of image beside 6.9 ms of work
// outside the images took five refreshes of a 120 Hz display, 24 images a second, the pace alone
// spacing them. Under 30 a second, the guard lowers it by whole sixteenths of it as soon as the
// middle of its newest times passes the slowest aim's target — its interval less the work beside
// the image and the times' sway, where it was a tenth under that —, and gives them back four
// seconds after the cost left room for them; never where the world's clock is its own, nor on a
// scale the page names.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createScaleControl } from './scaleControl.ts'
import { renderScaleBounds, type RenderScale } from './renderScaleOption.ts'
import { HZ120, simulate } from './scaleFit.fixture.ts'

/** A drawing buffer of 2880×1800: its default fraction, below the display's own size. */
const WIDTH = 2880,
  HEIGHT = 1800,
  MAX = renderScaleBounds(undefined, WIDTH * HEIGHT).max

/** The scale `rung` sixteenths of the default fraction under it, as the guard draws it. */
const rungOf = (rung: number) => MAX * (1 - rung / 16)

/** Whether `ms` is `expected` within a rounding. */
const near = (ms: number | null, expected: number) => Math.abs(ms! - expected) < 1e-9

/** A control of the page's `option` on the 2880×1800 buffer, the controller governing or not;
 *  its refresh measured on a second of light images at 120 Hz. Then the device's frames: `ms` of
 *  GPU at the default fraction, times `sway(frame)`, the scale's ratio to it to the `power` — 2,
 *  its area, unless said —, beside `beside` ms of work outside the images, which the control is
 *  told five times. */
function page(option?: RenderScale, governs = true) {
  const control = createScaleControl(option, undefined, governs),
    scene = { ms: 2, beside: 0, sway: (_: number) => 1, power: 2 },
    clock = { now: 0, frame: 0 }
  control.fit(WIDTH, HEIGHT)
  const device = {
    gpu: (s: number, f: number) => scene.ms * scene.sway(f) * (s / MAX) ** scene.power,
    other: () => scene.beside,
  }
  simulate(control, 120, device, clock)
  /** `frames` frames: each frame's scale and refreshes, and when it began, ms after the first. */
  const play = (frames: number, ms: number, beside: number, sway = (_: number) => 1, power = 2) => {
    Object.assign(scene, { ms, beside, sway, power })
    for (let k = 0; k < 5; k++) control.between(beside)
    const from = clock.now,
      run = simulate(control, frames, device, clock)
    let at = 0
    const began = run.shown.map((n) => (at += n * HZ120) - n * HZ120)
    return { ...run, began, seconds: (clock.now - from) / 1000 }
  }
  return { control, play }
}

/** The frames at which the scale changed. */
const stepsOf = (scales: number[]) =>
  scales.flatMap((s, i) => (i > 0 && s !== scales[i - 1] ? [i] : []))

test('a scene that holds 30 images a second keeps the default fraction: the guard does nothing', () => {
  const { control, play } = page()
  // 20 ms beside 6.9: four refreshes, 30 a second; under four's target, 26.08 ms.
  const run = play(400, 20, 6.9)
  assert.ok(run.seconds > 10)
  assert.deepEqual(new Set(run.scales), new Set([MAX]))
  assert.deepEqual(new Set(run.shown), new Set([4]))
  assert.equal(control.guarding, false)
  assert.ok(near(control.budgetMs, HZ120), `the budget the refresh: ${control.budgetMs}`)
})

test("the boss's frame: 31.5 ms beside 6.9 ms, five refreshes; one step of two sixteenths as soon as the middle of its newest times passes, then 30 images a second", () => {
  const { control, play } = page()
  const run = play(300, 31.5, 6.9),
    steps = stepsOf(run.scales)
  // Four refreshes less 7.15 ms beside — the work and a present — and the timer's grain of sway:
  // 26.08 ms. One sixteenth down draws 27.7, two 24.1: two — where a tenth of headroom off took
  // three, 20.8 ms, the device idle 5 ms of each image.
  assert.equal(steps.length, 1, `steps at ${steps}`)
  const [at] = steps
  assert.deepEqual(new Set(run.scales), new Set([MAX, rungOf(2)]))
  // The fifth heavy time of its nine newest, read two images late: the eighth image is drawn under
  // the fraction, 292 ms after the cost rose — where it waited a second of images over 30 a second.
  assert.equal(at, 7, `stepped at image ${at}`)
  assert.ok(run.began[at] < 300, `stepped ${run.began[at]} ms after the cost rose`)
  assert.deepEqual(new Set(run.shown.slice(0, at)), new Set([5]), 'before: 24 a second')
  assert.deepEqual(new Set(run.shown.slice(at)), new Set([4]), 'after: 30 a second')
  assert.equal(control.wanted(), rungOf(2))
  assert.equal(control.guarding, true)
  assert.ok(near(control.budgetMs, 4 * HZ120), `the budget four refreshes: ${control.budgetMs}`)
})

test('a cost that falls as the scale, not its area, steps twice — the second on the times since the first and the power they read — and holds there, never at the floor', () => {
  const { control, play } = page()
  // 28 ms at the default fraction beside 6.9, falling as the scale: the area's power takes one
  // sixteenth down, read 24.6 ms, drawn 26.25 — past the 26.08-ms target. Five times since that
  // step and the last before it read the power 1: one sixteenth more draws 24.5, and holds. Read over
  // the whole ring, the light scene's 2 ms at the fraction in it, the power read 0 — every rung the
  // same cost — and the guard stepped to its floor.
  const run = play(400, 28, 6.9, () => 1, 1),
    steps = stepsOf(run.scales)
  assert.deepEqual(
    steps.map((i) => run.scales[i]),
    [rungOf(1), rungOf(2)],
    `steps at ${steps}: ${steps.map((i) => run.scales[i] / MAX)}`,
  )
  assert.ok(steps[1] - steps[0] >= 5, `the second ${steps[1] - steps[0]} images after the first`)
  assert.equal(control.wanted(), rungOf(2))
  assert.deepEqual(new Set(run.shown.slice(steps[1])), new Set([4]), '30 a second from the second')
})

test('a scene grown lighter gets the default fraction back in one step, four seconds after it left room', () => {
  const { control, play } = page()
  play(300, 31.5, 6.9)
  assert.equal(control.wanted(), rungOf(2))
  // 12 ms at the default fraction beside 6.9: the rung's 9.2 ms, and the fraction's own 12 under
  // the room, the slowest interval less the work beside and two sways (25.98 ms).
  const run = play(600, 12, 6.9),
    steps = stepsOf(run.scales)
  assert.equal(steps.length, 1, `steps at ${steps}`)
  assert.equal(run.scales.at(-1), MAX)
  assert.ok(run.began[steps[0]] >= 4000, `back ${run.began[steps[0]]} ms after the cost fell`)
  assert.equal(control.guarding, false)
  assert.ok(near(control.budgetMs, HZ120), `the budget the refresh again: ${control.budgetMs}`)
})

test('a rung above whose cost the room does not hold is not taken: the target less a sway', () => {
  const { control, play } = page()
  play(300, 31.5, 6.9)
  // 30 ms at the default fraction: two sixteenths down draw 23.0 ms, one would draw 26.37, under
  // the 26.08-ms target's reach of a rise but past the room (25.98): kept, never to and fro.
  const run = play(600, 30, 6.9)
  assert.ok(run.seconds > 15)
  assert.deepEqual(new Set(run.scales), new Set([rungOf(2)]))
  assert.equal(control.wanted(), rungOf(2))
})

test('a cost that sways about a rung’s target steps down at most twice and never back up', () => {
  const { play } = page()
  // 26.8 ms at the default fraction, ±3 % frame to frame: past the target less its sway, one
  // sixteenth down draws 23.6 ms, under the room.
  const run = play(900, 26.81, 6.9, (f) => 1 + 0.03 * Math.sin(f))
  const lowered = stepsOf(run.scales)
  assert.ok(run.seconds > 25)
  assert.ok(lowered.length >= 1 && lowered.length <= 2, `steps at ${lowered}`)
  for (const i of lowered) assert.ok(run.scales[i] < run.scales[i - 1], 'never back up')
})

test('a hitch frame to frame moves nothing: the guard reads the middle of its newest times', () => {
  // 100 ms on every eighth frame, 15 on the others: a mean of them passes the 26-ms target, the
  // middle one holds it, and their high one is no sway — an eighth of the middle at most.
  const run = page().play(600, 15, 6.9, (f) => (f % 8 ? 1 : 100 / 15))
  assert.deepEqual(new Set(run.scales), new Set([MAX]))
})

test('the bench’s deterministic mode and a scale the page names: the guard never acts', () => {
  // A world on its own clock (`worldImageClock`): the runtime makes its control governing nothing.
  const fixed = page(undefined, false).play(300, 31.5, 6.9)
  assert.deepEqual(new Set(fixed.scales), new Set([MAX]))
  assert.deepEqual(new Set(fixed.shown), new Set([5]), 'the pace alone spaces the frames')
  // `--scale 0.5`: the page's number.
  const pinned = page(0.5).play(300, 31.5, 6.9)
  assert.deepEqual(new Set(pinned.scales), new Set([0.5]))
  // A page that names a scale under the guard's hold: that scale, at once; unset again, the
  // default fraction, the guard armed anew.
  const { control, play } = page()
  play(300, 31.5, 6.9)
  control.set(0.6)
  assert.equal(control.wanted(), 0.6)
  assert.deepEqual(new Set(play(300, 31.5, 6.9).scales), new Set([0.6]))
  control.set(undefined)
  assert.equal(control.wanted(), MAX)
  assert.equal(control.guarding, false)
})

test('a timer fallen silent leaves the guard no cost: the default fraction again', () => {
  const { control, play } = page()
  play(300, 31.5, 6.9)
  assert.equal(control.guarding, true)
  simulate(control, 20, { gpu: () => 31.5, timed: false })
  assert.equal(control.wanted(), MAX)
  assert.equal(control.guarding, false)
})

test('the images withheld while the view loads are no cost of the guard’s', () => {
  const control = createScaleControl(undefined)
  control.fit(WIDTH, HEIGHT)
  // Ten seconds of 40-ms loading images at 120 Hz, their times two images late: past the 30-ms
  // target, which the guard would step under a second on.
  for (let k = 0; k < 1200; k++) {
    control.tick(k * HZ120, true, true)
    control.drew(control.wanted(), true)
    if (k >= 2) control.observe(40, control.wanted())
  }
  assert.equal(control.wanted(), MAX)
})
