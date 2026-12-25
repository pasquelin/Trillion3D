// A view probe pixel's light history at rest (#1598, `temporalWgsl.ts`): a history that stands far from this image's read is blended
// as before, its count kept, and a noisy peak of light that stands is not cut from one image to the next. Whatever later makes the light
// follow a mover must keep both.
import test from 'node:test'
import assert from 'node:assert/strict'
import { VIEW_PROBE_FLAGS as F } from './screen/viewProbeLayout.ts'
import { LONGEST, temporalPixel, type TemporalPixel } from './temporalPixel.fixture.ts'

const STILL = F.temporal | F.occlusion | F.occlusionTemporal | F.youngHistory
const ROAD = {
  occlusion: [0, 1, 0, 0.6],
  hood: [
    [0, 1, 0, 0.6],
    [0.05, 0.05, 0.05, 0.05],
  ],
}

/** A pixel that reads `read`, its history holding `light` over `frames`. */
const pixelOf = (light: number, read = 0.2, frames = LONGEST): TemporalPixel => ({
  ...ROAD,
  fresh: [read, read, read, 0.01],
  kept: { light: [light, light, light], occlusion: [0, 1, 0, 0.6], counts: [frames, 0, LONGEST] },
})

test('at rest a history far from this image read is blended as before and keeps its count', () => {
  const still = temporalPixel(pixelOf(1), STILL)
  assert.ok(still.light[0]! > 0.8, `the history kept: ${still.light[0]}`)
  assert.equal(still.frames, LONGEST)
})

test('at rest a noisy peak of light that stands is not cut from one image to the next', () => {
  // A read at 1.3 and 0.7 in turn (one probe's noise), its history settled at one.
  let light = 1
  const lights: number[] = []
  for (let image = 0; image < 16; image++) {
    light = temporalPixel(pixelOf(light, image % 2 ? 0.7 : 1.3), STILL).light[0]!
    lights.push(light)
  }
  // Each image moves it by the read's share of the noise at most: 0.3 / (1 + LONGEST), and the word's step.
  for (let at = 1; at < lights.length; at++)
    assert.ok(Math.abs(lights[at]! - lights[at - 1]!) <= 0.6 / (1 + LONGEST) + 1 / 32, `${lights}`)
})
