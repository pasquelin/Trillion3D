// The flicker measure's rates are counted on the clock the world lives by (`imageIntervalMs`): a
// world on a fixed time step hands the pass its step, whatever the wall clock did between two images
// — a stall, a burst —, so two runs of one proof read one sequence of rates at 12, 30 or 120 images
// a second; a world on the wall clock, the gap between the display frames, the one the resolution
// controller measures (`ScaleControl.frameIntervalMs`), as before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime, scaleControl } from './frame.fixture.ts'
import { countMainImage } from '../../frame/backend/state/renderScale.ts'
import { TAA_VIEW } from './bindingsWgsl.ts'
import { flickerCountRate, flickerParallaxInverse, THIN_GEOMETRY_PERIODS } from './flickerRates.ts'

/** The wall clock's gaps between two images, ms, in turn: a stall, a burst, a hiccup, a refresh. */
const WALL = [500, 0.25, 7, 95, 1000 / 60]
/** The render grid's width the fixture draws (`frame.fixture.ts`). */
const WIDTH = 64

/** The rates of a frame `intervalMs` long (`null`, unknown): the flicker count's fade-in rate, the
 *  thin geometry's, the inverse of the parallax speed past which a texel is moving. */
const ratesOf = (intervalMs: number | null) => [
  flickerCountRate(intervalMs),
  flickerCountRate(intervalMs, THIN_GEOMETRY_PERIODS),
  flickerParallaxInverse(WIDTH, intervalMs),
]

/** Twelve images entered as the engine enters them — the main view's count (`countMainImage`), then
 *  the pass —, the display's frames `WALL` apart, the world living `stepMs` a frame on a fixed time
 *  step (the image's own clock, `imageTimeMs`), on the wall clock where none is given. Each image's
 *  rates as the pass wrote them (`ratesOf`'s order), and the interval the resolution controller
 *  measured before it. */
function play(stepMs?: number) {
  const { rt, frame } = runtime()
  const real = Float64Array.of(0),
    timeline = { currentTime: 1000 },
    saved = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.assign(rt, { timing: {} })
  Object.assign(rt.context, { worldImageClock: stepMs !== undefined, realClock: real })
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { timeline } })
  const { at } = TAA_VIEW,
    images: { rates: number[]; wall: number | null }[] = []
  try {
    for (let image = 0; image < 12; image++) {
      timeline.currentTime += WALL[image % WALL.length]
      // The world's frames lived: the steps taken times the step (`frames.ts`).
      if (stepMs !== undefined) real[0] = ((image + 1) * stepMs) / 1000
      countMainImage(rt)
      const u = frame(false)!
      const rates = [u[at.preExposure + 2], u[at.preExposure + 3], u[at.rates]]
      images.push({ rates, wall: scaleControl(rt).frameIntervalMs })
    }
  } finally {
    if (saved) Object.defineProperty(globalThis, 'document', saved)
    else Reflect.deleteProperty(globalThis, 'document')
  }
  return images
}

/** Whether the rates the pass wrote are `expected`, to the float the uniform holds. */
const same = (written: number[], expected: number[]) =>
  written.every((value, k) => Math.abs(value - expected[k]) <= 1e-6 * Math.max(1, expected[k]))

test('on a fixed time step the flicker rates are the step’s, whatever the wall clock did', () => {
  const steps = [1000 / 12, 1000 / 30, 1000 / 120]
  const read = steps.map((stepMs) => {
    const images = play(stepMs)
    assert.ok(same(images[0].rates, ratesOf(null)), 'the first image: no interval before it')
    for (const [k, { rates, wall }] of images.entries())
      if (k > 0)
        assert.ok(
          same(rates, ratesOf(stepMs)),
          `${(1000 / stepMs).toFixed(0)} a second, image ${k} after ${wall} ms of the wall clock: ${rates}`,
        )
    return images.at(-1)!.rates.join()
  })
  assert.equal(new Set(read).size, steps.length, 'each step its own rates')
})

test('on the wall clock the flicker rates are the gap between the display frames, as measured', () => {
  const images = play()
  for (const [k, { rates, wall }] of images.entries()) {
    assert.ok(same(rates, ratesOf(wall)), `image ${k}: the controller's ${wall} ms, ${rates}`)
    if (k > 0) assert.ok(Math.abs(wall! - WALL[k % WALL.length]) < 1e-9, `image ${k}: ${wall}`)
  }
  // The stall's, the burst's and the hiccup's rates are apart: the pass followed each gap.
  const [stall, burst, hiccup] = [5, 6, 7].map((k) => images[k].rates.join())
  assert.equal(new Set([stall, burst, hiccup]).size, 3)
})
