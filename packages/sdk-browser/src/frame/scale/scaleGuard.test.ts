// The default fraction's guard (`scaleGuard.ts`): the render scale a page leaves unset was the
// display's default fraction whatever its frames cost — 31.5 ms of image beside 6.9 ms of work
// outside the images took five refreshes of a 120 Hz display, 24 images a second, the pace alone
// spacing them; and where the fraction left its slot spare, the device idled. The guard takes the
// rate first — the fewest whole refreshes the image at half the display holds, 30 a second at the
// slowest —, then the largest image in sixty-fourths of the fraction that holds it: whole sixteenths
// down as soon as the middle of its newest times passes the aim's target, sixty-fourths up four
// seconds after the cost left room for them, past the fraction too, a cost brought to another scale
// by the power its steps taught it, else never to a kinder one; never where the world's clock is
// its own, nor on a scale the page names.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createScaleControl } from './scaleControl.ts'
import { renderScaleBounds, type RenderScale } from './renderScaleOption.ts'
import { HZ120, simulate } from './scaleFit.fixture.ts'

/** A drawing buffer of 2880×1800: its default fraction, below the display's own size. */
const WIDTH = 2880,
  HEIGHT = 1800,
  MAX = renderScaleBounds(undefined, WIDTH * HEIGHT).max

/** The scale `rung` sixty-fourths of the default fraction under it — above it where negative —,
 *  as the guard draws it. */
const at = (rung: number) => MAX * (1 - rung / 64)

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

test('a scene going as the area: one climb past the fraction teaches its power, then one step down to 40 a second', () => {
  const { control, play } = page()
  // 20 ms beside 6.9 holds four refreshes; read at half the display as its side, 18.1 ms, 25.2
  // with the work beside: four still. The room, 25.98 ms, holds eight sixty-fourths past the
  // fraction read as the area (25.31 ms), taken once the targets are made at 0.625 of the display.
  // There the two times read the area: 16.3 ms at half the display, three refreshes; their target,
  // 17.75 ms, one sixteenth under the fraction holds (17.58).
  const run = play(400, 20, 6.9),
    steps = stepsOf(run.scales)
  assert.equal(steps.length, 2, `steps at ${steps}`)
  const [climb, rate] = steps
  assert.deepEqual([run.scales[climb], run.scales[rate]], [at(-8), at(4)])
  assert.deepEqual(new Set(run.shown.slice(0, rate)), new Set([4]), 'before: 30 a second')
  assert.deepEqual(new Set(run.shown.slice(rate)), new Set([3]), 'after: 40 a second')
  assert.equal(control.guarding, true)
  assert.ok(near(control.budgetMs, 3 * HZ120), `the budget three refreshes: ${control.budgetMs}`)
})

test("the boss's frame: 31.5 ms beside 6.9 ms, five refreshes; three sixteenths down as soon as the middle of its newest times passes, then 30 images a second, and the sixty-fourths its slot still holds four seconds on", () => {
  const { control, play } = page()
  const run = play(300, 31.5, 6.9),
    steps = stepsOf(run.scales)
  // Half the display draws 28.5 ms read as its side, 35.6 beside the work: the slowest aim, four
  // refreshes. Its target: four refreshes less 7.15 ms beside and the timer's grain of sway,
  // 26.08 ms. Read as the side, one sixteenth down draws 29.5, two 27.6, three 25.6: three, drawn
  // 20.8 — a saving never read larger than it may be.
  assert.equal(steps.length, 2, `steps at ${steps}`)
  const [down, up] = steps
  assert.deepEqual([run.scales[down], run.scales[up]], [at(12), at(6)])
  // The fifth heavy time of its nine newest, read two images late: the eighth image is drawn under
  // the fraction, 292 ms after the cost rose — where it waited a second of images over 30 a second.
  assert.equal(down, 7, `stepped at image ${down}`)
  assert.ok(run.began[down] < 300, `stepped ${run.began[down]} ms after the cost rose`)
  // Six sixty-fourths back draw 25.87 ms read as the area, under the room — the target less a
  // sway —; seven, 26.77, past it: taken once asked four seconds.
  assert.ok(run.began[up] - run.began[down] >= 4000, `up ${run.began[up] - run.began[down]} ms on`)
  assert.deepEqual(new Set(run.shown.slice(0, down)), new Set([5]), 'before: 24 a second')
  assert.deepEqual(new Set(run.shown.slice(down)), new Set([4]), 'after: 30 a second')
  assert.equal(control.wanted(), at(6))
  assert.equal(control.guarding, true)
  assert.ok(near(control.budgetMs, 4 * HZ120), `the budget four refreshes: ${control.budgetMs}`)
})

test('a cost that falls as the scale, not its area: one step down read as the side, then back up to the nearest rung a power is learnt from, read as the side, which teaches it — the next climb read as the side too, past the fraction', () => {
  const { control, play } = page()
  // 28 ms at the default fraction beside 6.9, falling as the scale: one sixteenth down reads
  // 26.25 ms, past the 26.08-ms target; two, 24.5, drawn so. A step down on a cost that rose
  // teaches nothing: read as the area, a sixty-fourth back up draws 25.38, two 26.28; read as the
  // side, three — 5.4 % of the scale, the nearest a power is learnt from — 25.81, under the room,
  // 25.98: taken four seconds on, drawn so, the side learnt. A fourth reads 26.25, past the room.
  const run = play(400, 28, 6.9, () => 1, 1),
    steps = stepsOf(run.scales)
  assert.deepEqual(
    steps.map((i) => run.scales[i]),
    [at(8), at(5)],
    `steps at ${steps}: ${steps.map((i) => run.scales[i] / MAX)}`,
  )
  assert.ok(run.began[steps[1]] - run.began[steps[0]] >= 4000, 'back four seconds on')
  assert.deepEqual(new Set(run.shown.slice(steps[0])), new Set([4]), '30 a second from the step')
  assert.equal(control.wanted(), at(5))
  // 25 ms at the fraction: read as the side it learnt, the fraction and two sixty-fourths past it
  // hold the room, 25.78 ms — where no power learnt would take it one sixty-fourth under the
  // fraction, the nearest rung a power is learnt from (the area's reading, two under it). The
  // step stops at the fraction while the targets are made at 0.625 of the display.
  const light = play(400, 25, 6.9, () => 1, 1),
    climbs = stepsOf(light.scales)
  assert.deepEqual(
    climbs.map((i) => light.scales[i]),
    [MAX, at(-2)],
    `climbs at ${climbs}: ${climbs.map((i) => light.scales[i] / MAX)}`,
  )
  assert.equal(control.allocated(), 0.625)
})

test('a scene grown lighter: 40 a second, the slot it leaves given back to the fraction, then past it once the targets are asked an eighth of the display above', () => {
  const { control, play } = page()
  play(300, 31.5, 6.9)
  assert.equal(control.wanted(), at(6))
  // 12 ms at the default fraction beside 6.9: 9.8 at half the display, 16.9 with the work beside —
  // three refreshes, 40 a second. Three's room, 17.65 ms, holds the fraction and thirteen
  // sixty-fourths past it (17.37 ms). The targets made at the fraction, the first step stops there
  // and asks them at 0.75 of the display; the next, four seconds on, takes the rest.
  const run = play(600, 12, 6.9),
    steps = stepsOf(run.scales)
  assert.equal(steps.length, 2, `steps at ${steps}`)
  assert.deepEqual([run.scales[steps[0]], run.scales[steps[1]]], [MAX, at(-13)])
  assert.ok(run.began[steps[0]] >= 4000, `back ${run.began[steps[0]]} ms after the cost fell`)
  assert.ok(run.began[steps[1]] - run.began[steps[0]] >= 4000, 'past it four seconds on')
  assert.deepEqual(new Set(run.shown), new Set([3]), '40 a second throughout')
  assert.equal(control.allocated(), 0.75, 'the targets asked an eighth above the rung')
  assert.equal(control.guarding, true)
  assert.ok(near(control.budgetMs, 3 * HZ120), `the budget three refreshes: ${control.budgetMs}`)
})

test('a rung above whose cost the room does not hold is not taken: the sixty-fourths under it are', () => {
  const { control, play } = page()
  play(300, 31.5, 6.9)
  // 30 ms at the default fraction: four refreshes. Six sixty-fourths down draw 24.6 ms, five 25.5,
  // four 26.37 — past the room (25.98), under the target's reach of a rise: five, never four.
  const run = play(600, 30, 6.9)
  assert.ok(run.seconds > 15)
  assert.deepEqual(new Set(run.scales), new Set([at(6), at(5)]))
  assert.equal(control.wanted(), at(5))
})

test('a cost that sways about a rung’s target steps down once, then up by sixty-fourths, never to and fro', () => {
  const { control, play } = page()
  // 26.8 ms at the default fraction, ±3 % frame to frame: past the target less its sway, one
  // sixteenth down draws 23.6 ms; one or two sixty-fourths back hold the room, the high time of nine
  // steadier than their middle.
  const run = play(900, 26.81, 6.9, (f) => 1 + 0.03 * Math.sin(f))
  const steps = stepsOf(run.scales)
  assert.ok(run.seconds > 25)
  assert.ok(steps.length >= 2 && steps.length <= 3, `steps at ${steps}`)
  assert.equal(run.scales[steps[0]], at(4))
  for (const i of steps.slice(1)) assert.ok(run.scales[i] > run.scales[i - 1], 'then only up')
  assert.ok([at(3), at(2)].includes(control.wanted()), `held at ${control.wanted() / MAX}`)
})

test('a hitch frame to frame moves nothing: the guard reads the middle of its newest times', () => {
  // 100 ms on every eighth frame, 15 on the others: a mean of them passes three refreshes' target,
  // the middle one holds it, and their high one is no sway — an eighth of the middle at most.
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
