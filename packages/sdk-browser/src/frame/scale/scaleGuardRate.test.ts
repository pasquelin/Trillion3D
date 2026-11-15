// The default fraction's guard takes the rate first (`scaleGuard.ts`): the fewest whole refreshes
// the image at half the display holds — never fewer pixels for a faster rate —, then the largest
// image that holds it, under the fraction or past it; under half the display only to hold 30 a
// second. A cost is brought to another scale by the power the guard's steps taught it, else never
// to a kinder one: read as the area, the boss's street — 27 ms at the default fraction of a
// 2840×2020 buffer, 25.3 at 0.506, its side — took a step for 40 a second that held 30, the image
// smaller and the device idle 7 to 9 ms of each image. Where no step taught it a power, a step up
// goes as far as the area's reading holds or to the nearest rung a power is learnt from, read as
// the side, and its first times teach the power: the long street, going as the scale to the power
// 0.25, climbs to the display's own size, where the boss's browser kept it at 0.405 of it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createScaleControl } from './scaleControl.ts'
import { autoFloor, renderScaleBounds } from './renderScaleOption.ts'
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
 *  then `load.frames` frames of `load.ms` of GPU at the default fraction — none unless said —, and
 *  `frames` of `ms`, going as the scale to the `power`, beside 0.35 ms of work outside the images —
 *  0.6 with a present —, which the control is told five times: each frame's scale and refreshes,
 *  and when it began, ms after the first. */
function street(frames: number, ms: number, power: number, load = { frames: 0, ms }) {
  const control = createScaleControl(undefined),
    scene = { ms: 2 },
    clock = { now: 0, frame: 0 }
  control.fit(WIDTH, HEIGHT)
  const device = { gpu: (s: number) => scene.ms * (s / MAX) ** power, other: () => 0.35 }
  simulate(control, 120, device, clock)
  for (let k = 0; k < 5; k++) control.between(0.35)
  scene.ms = load.ms
  const loading = simulate(control, load.frames, device, clock)
  scene.ms = ms
  const played = simulate(control, frames, device, clock),
    run = {
      shown: [...loading.shown, ...played.shown],
      scales: [...loading.scales, ...played.scales],
    }
  let from = 0
  const began = run.shown.map((n) => (from += n * HZ120) - n * HZ120),
    steps = run.scales.flatMap((s, i) => (i > 0 && s !== run.scales[i - 1] ? [i] : [])),
    scaled = steps.map((i) => run.scales[i])
  return { control, ...run, began, steps, scaled }
}

test("the boss's street as his browser drew it: 27.0 ms at 0.540 going as the scale's side holds no faster rate — four refreshes, the image climbing past the fraction to fill the slot, the wait the work beside and two sways", () => {
  // Read as the side, half the display draws 25.0 ms, 25.6 with the work beside: four refreshes.
  // Their room, 32.53 ms, holds six sixty-fourths past the fraction read as the area (32.30),
  // drawn 29.53: the side learnt, the next step goes to thirteen (32.48), the targets asked at 0.625
  // then 0.75 of the display, ten sixty-fourths taken while the second are made.
  const run = street(600, 27, 1),
    { control } = run
  assert.deepEqual(run.scaled, [at(-6), at(-10), at(-13)], `steps at ${run.steps}`)
  assert.ok(run.began[run.steps[1]] - run.began[run.steps[0]] >= 4000)
  assert.ok(run.began[run.steps[2]] - run.began[run.steps[1]] >= 4000)
  assert.ok(Math.min(...run.scales) === MAX, 'never under the fraction')
  assert.deepEqual(new Set(run.shown), new Set([4]), '30 a second throughout')
  assert.equal(control.allocated(), 0.75)
  const budget = control.budgetMs!,
    wait = budget - 27 * (at(-13) / MAX)
  assert.ok(near(budget, 4 * HZ120), `the budget four refreshes: ${budget}`)
  assert.ok(wait > 0.8 && wait < 0.9, `${wait} ms of the slot left: 0.6 beside, two sways`)
})

/** The frames of a load before the long street: 38.7 ms at the default fraction, five refreshes. */
const LOAD = 40

test("the boss's long street: 27 ms at 0.540 going as the scale to the power 0.25, 25.6 at 0.439, after a load — its steps down hold what they can and teach nothing, then the image climbs by measured steps to the display's own size, 31.5 ms at 30 a second", () => {
  // The load read as the side: three sixteenths down hold its 38.7 ms (31.44), drawn 36.74; the
  // floor holds those (31.98), drawn 35.49 — four refreshes held by none. After it, 24.76 ms at
  // the floor: read as the area — the load's steps taught nothing —, thirteen sixty-fourths under
  // the fraction hold the room, 31.45 ms; read as the side, sixteen, the nearer. Thirteen draw
  // 25.51: the power 0.25 learnt, the display's own size draws 31.50, under the room less a sway,
  // 32.43 — the step stops at the fraction while the targets are made there, then takes the rest.
  const run = street(600, 27, 0.25, { frames: LOAD, ms: 38.7 }),
    { control } = run
  assert.deepEqual(run.scaled, [at(12), autoFloor(MAX), at(13), MAX, 1], `steps at ${run.steps}`)
  assert.ok(run.steps[1] < LOAD, "the load's steps within it")
  const after = run.began[run.steps[2]] - run.began[LOAD]
  assert.ok(after >= 4000 && after < 5000, `the first climb ${after} ms after the load`)
  assert.ok(run.began[run.steps[3]] - run.began[run.steps[2]] >= 4000)
  assert.ok(run.began[run.steps[4]] - run.began[run.steps[3]] >= 4000)
  assert.deepEqual(new Set(run.shown.slice(LOAD)), new Set([4]), '30 a second after the load')
  assert.equal(control.allocated(), 1, "the targets made at the display's own size")
  const wait = control.budgetMs! - 27 * (1 / MAX) ** 0.25
  assert.ok(near(control.budgetMs, 4 * HZ120), `the budget four refreshes: ${control.budgetMs}`)
  assert.ok(wait > 1.8 && wait < 1.9, `${wait} ms of the slot left at the display's own size`)
})

test('the street going as the area: one climb past the fraction teaches it, then the rate — one sixteenth under the fraction, 40 a second', () => {
  // Six sixty-fourths past the fraction draw 32.30 ms, the area: half the display draws 23.1 ms,
  // three refreshes. Their target, 24.3 ms, one sixteenth under the fraction holds (23.73), and the
  // trial holds it: 24.33 ms with the work beside, under 25.
  const run = street(400, 27, 2)
  assert.deepEqual(run.scaled, [at(-6), at(4)], `steps at ${run.steps}`)
  assert.deepEqual(new Set(run.shown.slice(run.steps[1])), new Set([3]), 'then 40 a second')
  assert.ok(near(run.control.budgetMs, 3 * HZ120), 'the budget three refreshes')
})

test('a faster rate never takes the image under half the display: the step down stops at it', () => {
  // 28 ms at the default fraction going as the area, learnt four sixty-fourths past it: 24.0 at
  // half the display, three refreshes. One sixteenth under the fraction draws 24.61, past the
  // 24.3-ms target; two would draw 21.4 at 0.47 of the display — the step stops at half of it.
  const run = street(400, 28, 2)
  assert.deepEqual(run.scaled, [at(-4), 0.5], `steps at ${run.steps}`)
  assert.deepEqual(new Set(run.shown.slice(run.steps[1])), new Set([3]), '40 a second')
})

test('the lake: 50 ms at the default fraction holds no faster rate than 30 a second; down to the floor to hold 30, then back up by sixty-fourths', () => {
  // The slowest aim's target, 32.63 ms, no sixteenth down holds read as the side: the floor, drawn
  // 25.0. Four seconds on, read as the area, six sixty-fourths back draw 31.75, under the room.
  const run = street(400, 50, 2)
  assert.deepEqual(run.scaled, [autoFloor(MAX), at(13)], `steps at ${run.steps}`)
  assert.ok(run.began[run.steps[1]] - run.began[run.steps[0]] >= 4000, 'back up four seconds on')
  assert.deepEqual(new Set(run.shown.slice(run.steps[0])), new Set([4]), '30 a second from it')
})

test('a faster aim its step does not hold is refused at once, the power it showed learnt, and the slot filled at the slower one', () => {
  // 26 ms at the default fraction going as half the side: 24.1 at half the display read as the
  // side, three refreshes — drawn 25.0, 25.6 with the work beside: past them, refused at once.
  // Half the side learnt, the image climbs back past the fraction to thirty-six sixty-fourths
  // (32.5 ms), the targets asked at 0.875 of the display.
  const run = street(600, 26, 0.5)
  assert.deepEqual(run.scaled, [0.5, MAX, at(-36)], `steps at ${run.steps}`)
  assert.deepEqual(new Set(run.shown), new Set([4]), 'three refreshes never held')
  assert.ok(near(run.control.budgetMs, 4 * HZ120), 'the budget four refreshes')
})

test("a light view takes its slot's spare past the default fraction once its targets are made there, and comes down to the targets in place", () => {
  // 12 ms at the default fraction: 11.1 at half the display read as the side, two refreshes, 60 a
  // second. Their room, 15.87 ms, holds nine sixty-fourths past the fraction read as the area
  // (15.61 ms): the targets asked at 0.625 of the display, the step taken once they are made.
  const run = street(600, 12, 2),
    { control } = run
  assert.equal(control.wanted(), at(-9))
  assert.equal(control.allocated(), 0.625)
  assert.deepEqual(new Set(run.shown), new Set([2]), '60 a second throughout')
  assert.ok(near(control.budgetMs, 2 * HZ120), `the budget two refreshes: ${control.budgetMs}`)
  // The targets in place made at the fraction again — a memory cap —: the guard comes down to it.
  control.drew(control.wanted(), true, MAX)
  assert.equal(control.wanted(), MAX)
})
