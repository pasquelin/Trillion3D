// A history's light is stored in halves (`temporalStored`, run in JavaScript by `shaderRun`), rounded up or down by chance with the odds
// that make it right on average: a still mirror's history, blended at one over its count, is no longer held where the blend moves it by
// less than half a step of its halves. Whatever its size, a leftover is under one step of an 8-bit display within the images the law
// takes to forget a change (`imagesToForget`), at the setting's count and at a settled mirror's, the draw the shader's hash of the pixel
// and the image's index (#1598). Mutant: the draw at a half (`frameRandom(coord,reflectionView.temporal.z).x` as `0.5`: the store
// rounded to the nearest half), red — a leftover under 48 steps of a half is never moved at 96 images.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { rand3dPcg16 } from '../../materials/graph/noiseHash.fixture.ts'
import { linearToSrgb, srgbToLinear } from '../../../../math/src/color/color.ts'
import { imagesToForget } from '../../lighting/bounce/screen/historyReady.ts'
import { REFLECTION_TEMPORAL_WGSL } from './temporalWgsl.ts'

/** The view's words the store reads: the image's index in `z`, which the run moves. */
const temporal = [0, 0, 0, 0]
const { temporalStored } = shaderRun<{
  temporalStored: (light: number[], coord: number[]) => number[]
}>(wgslModule(REFLECTION_TEMPORAL_WGSL), ['temporalStored'], {
  reflectionView: { temporal },
  // The shader's hash in 32-bit words, which the runner's doubles and its bitcast of an integer do not keep.
  frameRandom: (p: number[], slot: number) =>
    rand3dPcg16([p[0]!, p[1]!, slot])
      .slice(0, 2)
      .map((word) => word / 65536),
})

/** One step of an 8-bit sRGB display at the linear light `x`. */
const displayStep = (x: number) => srgbToLinear(linearToSrgb(x) + 1 / 255) - x
/** A half's step at `x`: the power of two at or under it over 2¹⁰. */
const halfStep = (x: number) => 2 ** (Math.floor(Math.log2(x)) - 10)

/** What the history of `pixel` holds after `images` images blended at one over `count` toward `light`, from `start`. */
function forgotten(pixel: number[], start: number, light: number, count: number, images: number) {
  let held = start
  for (let k = 0; k < images; k++) {
    temporal[2] = k
    held = temporalStored([held + (light - held) / count, 0, 0], pixel)[0]!
  }
  return held
}

test('what is stored is finite, never below zero and within a step of a half of the light, from none to past the halves’ range', () => {
  for (const light of [0, 1e-7, 6.1e-5, 0.3, 1, 1000, 65504, 70000])
    for (let k = 0; k < 16; k++) {
      temporal[2] = k
      const stored = temporalStored([light, light / 2, 0], [k, 3])
      for (const [c, value] of stored.entries()) {
        const asked = [light, light / 2, 0][c]!
        assert.ok(Number.isFinite(value) && value >= 0, `${value} for ${asked}`)
        assert.ok(Math.abs(value - asked) <= asked * 2 ** -9, `${value} for ${asked}`)
      }
    }
})

test('a leftover of any size is under one display step within the images the law takes to forget a change, at the setting’s count and a settled mirror’s', () => {
  for (const count of [12, 96]) {
    const images = imagesToForget(count)
    for (const light of [0.05, 0.3, 0.9]) {
      // From one step of a half to just under the 48 a rounding to the nearest holds at 96 images, a tenth of the light, the light whole.
      const leftovers = [1, 3, 10, 30, 47]
        .map((s) => s * halfStep(light))
        .concat([light / 10, light])
      for (const left of leftovers)
        for (const start of [light + left, Math.max(light - left, 0)])
          for (let x = 0; x < 8; x++) {
            const kept = forgotten([x, 5], start, light, count, images) - light
            assert.ok(
              Math.abs(kept) < displayStep(light),
              `count ${count}, light ${light}, from ${start}: ${kept} kept after ${images} images, a display step ${displayStep(light)}`,
            )
          }
    }
  }
})
