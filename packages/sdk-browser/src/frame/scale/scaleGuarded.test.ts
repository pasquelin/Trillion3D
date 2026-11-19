// The engine's own fraction, the render scale a page leaves unset (`renderScaleOption.ts`
// `RenderScaleBounds.guarded`): held while its images fit 30 a second's interval, lowered toward the
// floor of 'auto' only to hold them, given back as the cost falls — never where the world's clock is
// its own. Where it stayed fixed whatever its cost, a 40 ms image on a 120 Hz display was shown
// five refreshes apart and nothing came down.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createScaleControl } from './scaleControl.ts'
import { renderScaleBounds } from './renderScaleOption.ts'
import { HZ120, simulate } from './scaleFit.fixture.ts'

/** The bench's page-scale drawing buffer: its default fraction is half the display. */
const WIDTH = 4112,
  HEIGHT = 2294,
  FRACTION = 0.5,
  FLOOR = 0.5 * Math.SQRT1_2
/** Frames in a run: five seconds at 120 Hz. */
const RUN = 600

/** A controller of the engine's own fraction on that buffer, `governs` as the runtime gives it. */
function standard(governs = true) {
  const control = createScaleControl(undefined, undefined, governs)
  control.fit(WIDTH, HEIGHT)
  control.rules.dynamicResolutionFrameTimeBudgetMs = 0
  return control
}

/** An image costing `ms` at the fraction, going as the area drawn. */
const costing = (ms: number) => (s: number) => ms * (s / FRACTION) ** 2

const tail = <T>(list: T[], n: number) => list.slice(list.length - n)

test('the engine’s own fraction is guarded from it down to the floor of ’auto’, fixed where the controller does not govern or the display is drawn whole', () => {
  const pixels = WIDTH * HEIGHT
  assert.deepEqual(renderScaleBounds(undefined, pixels), {
    auto: true,
    min: FLOOR,
    max: FRACTION,
    guarded: true,
  })
  assert.deepEqual(renderScaleBounds(Number.NaN, pixels), renderScaleBounds(undefined, pixels))
  assert.deepEqual(renderScaleBounds(undefined, pixels, false), {
    auto: false,
    min: FRACTION,
    max: FRACTION,
  })
  assert.deepEqual(renderScaleBounds(undefined, 1280 * 720), { auto: false, min: 1, max: 1 })
  assert.deepEqual(renderScaleBounds(0.5, pixels), { auto: false, min: 0.5, max: 0.5 })
})

test('an image that holds 30 a second keeps the fraction: the image is the same moving or still', () => {
  const control = standard(),
    { scales } = simulate(control, RUN, { gpu: costing(20) })
  assert.ok(
    scales.every((s) => s === FRACTION),
    `${[...new Set(scales)]}`,
  )
})

test('a 40 ms image at 120 Hz: the scale comes down until its images fit four refreshes, never under the floor', () => {
  const control = standard(),
    { shown, scales } = simulate(control, RUN, { gpu: costing(40) })
  const s = control.wanted()
  assert.ok(s < FRACTION, `${s} under the fraction`)
  assert.ok(s >= FLOOR, `${s} not under the floor`)
  assert.ok(costing(40)(s) <= 4 * HZ120, `${costing(40)(s)} ms within 30 a second's interval`)
  assert.ok(
    tail(shown, 240).every((n) => n <= 4),
    'every image of the last two seconds shown within four refreshes',
  )
  assert.equal(new Set(tail(scales, 240)).size, 1, 'and the scale held there')
})

test('the cost falls back: the fraction is given back', () => {
  const control = standard(),
    clock = { now: 0, frame: 0 }
  simulate(control, RUN, { gpu: costing(40) }, clock)
  assert.ok(control.wanted() < FRACTION)
  simulate(control, RUN, { gpu: costing(20) }, clock)
  assert.equal(control.wanted(), FRACTION)
})

test('a world on its own clock keeps the fraction whatever the cost', () => {
  const control = standard(false),
    { scales } = simulate(control, RUN, { gpu: costing(40) })
  assert.ok(scales.every((s) => s === FRACTION))
})

test('a scene too heavy for the floor: the scale rests at the floor and the pace takes the refreshes', () => {
  const control = standard(),
    { shown } = simulate(control, RUN, { gpu: costing(120) })
  assert.ok(Math.abs(control.wanted() - FLOOR) < 1e-9, `${control.wanted()}`)
  assert.ok(tail(shown, 120).every((n) => n > 4))
})
