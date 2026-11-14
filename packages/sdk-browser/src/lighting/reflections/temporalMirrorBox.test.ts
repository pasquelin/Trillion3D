// What a mirror's accumulation holds its history to and blends it in (`temporalWindow`, `temporalBlend`, run in JavaScript by
// `shaderRun`): the least and the most of the 3 × 3 resolved round the pixel, its own included, beside the window's mean and extent; and
// the blend in linear light for a mirror, the denoiser's space for a rough lobe, between by the roughness — a highlight a jittered pixel
// sees one image in two keeps its energy.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_TEMPORAL_WGSL } from './temporalWgsl.ts'

type Window = { centre: number[]; extent: number[]; low: number[]; high: number[] }

/** The shipped functions, the denoiser's space of a tonemap range of 10 at a pre-exposure of one (a radiance of 40 is 8 there), the
 *  rays' ceiling far above; the staged neighbourhood `staged(o)` at the offset `o` from the pixel (its value, its weight). */
const shipped = (staged: (o: number[]) => number[] = () => [0, 0, 0, 0]) =>
  shaderRun<{
    temporalWindow: (local: number[], centre: number[]) => Window
    temporalBlend: (kept: number[], now: number[], share: number, rough: number) => number[]
    reflectionDenoised: (c: number[]) => number[]
    reflectionLinear: (d: number[]) => number[]
  }>(
    wgslModule(REFLECTION_TEMPORAL_WGSL),
    ['temporalWindow', 'temporalBlend', 'reflectionDenoised', 'reflectionLinear'],
    {
      reflectionView: { denoise: [12, 1, 0.03, 10], light: [1e6, 0, 0, 0] },
      view: { preExposure: [1, 0, 0, 0] },
      temporalShare: (s: number[]) => staged([s[0]! - 2, s[1]! - 2]),
    },
  )

test('the window gives the least and the most of the 3 × 3 that hold a value, the pixel’s own included, beside the 5 × 5’s mean', () => {
  // A highlight of 8 one pixel right, 9 two pixels left (outside the 3 × 3), nothing held one pixel down.
  const staged = ([x, y]: number[]) =>
    x === 1 && y === 0
      ? [8, 0, 0, 1]
      : x === -2 && y === 0
        ? [9, 0, 0, 1]
        : x === 0 && y === 1
          ? [0, 0, 0, 0]
          : [1, 0, 0, 1]
  const window = shipped(staged).temporalWindow([0, 0], [2, 0, 0])
  assert.deepEqual(
    [window.low[0], window.high[0]],
    [1, 8],
    'none held is no least, the ring past it no most',
  )
  // The mean of the 21 values held (the pixel's 2, a 0 that holds nothing, 8, 9 and seventeen of 1) over the 20 that hold.
  assert.ok(Math.abs(window.centre[0]! - (2 + 8 + 9 + 17) / 20) < 1e-9, `${window.centre}`)
})

test('a mirror’s history and this image’s are blended in linear light — energy kept —, a rough lobe’s in the denoiser’s space as before, bit for bit, between by the roughness', () => {
  const run = shipped()
  const [lit, dark] = [run.reflectionDenoised([40, 40, 40]), [0, 0, 0]]
  // A mirror lit one image in two: half of 40 and of 0, 20.
  const mirror = run.reflectionLinear(run.temporalBlend(lit, dark, 0.5, 0))
  assert.ok(Math.abs(mirror[0]! - 20) < 1e-4, `${mirror}`)
  // A rough lobe: the mean of the two in the denoiser's space, bit for bit — 40 is about 8 there, the mean about 4 (6.67 once turned
  // back): about, as the luminance's weights, the Y row of the working space's matrix to ten digits, sum to 1 + 10⁻¹⁰. The mirror's
  // roughness as a device holds it, the f32 nearest 0.05, the shader's constant.
  assert.deepEqual(
    run.temporalBlend(lit, dark, 0.5, Math.fround(0.05)),
    lit.map((v) => v / 2),
  )
  assert.ok(Math.abs(lit[0]! - 8) < 1e-8, `${lit}`)
  // Half way: between.
  const half = run.reflectionLinear(run.temporalBlend(lit, dark, 0.5, 0.025))[0]!
  assert.ok(half > 6.7 && half < 20, `${half}`)
  // Never past the brighter of the two.
  assert.ok(run.reflectionLinear(run.temporalBlend(lit, lit, 0.3, 0))[0]! <= 40 + 1e-4)
})
