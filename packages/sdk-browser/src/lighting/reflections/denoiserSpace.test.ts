// The reflections' denoiser space and back (`reflectionDenoised`, `reflectionLinear`, run in JavaScript by `shaderRun`): a radiance at
// the rays' ceiling comes back whole, and a value at or past the ceiling's place in the space — a resample's lobes overshoot the
// brightest texel they weigh — comes back at the ceiling, never divided by the space's pole.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_TEXEL_WGSL } from './texelWgsl.ts'

type Vec3 = [number, number, number]

/** The brightest a ray brings back (`ReflectionView.light.x`, the setting's 40 in the display's white over a pre-exposure of one), and
 *  the tone range (`ReflectionView.denoise.w`): the space's scale s = 0.1, the ceiling at t = 4 / 5 of the pole. */
const CEILING = 40
const SCOPE = {
  view: { preExposure: [1, 0, 0, 0] },
  reflectionView: { denoise: [12, 1, 0.03, 10], light: [CEILING, 0, 0, 0] },
}

const { reflectionDenoised, reflectionLinear, reflectionLinearUnder, luminance } = shaderRun<{
  reflectionDenoised: (c: Vec3) => Vec3
  reflectionLinear: (d: Vec3) => Vec3
  reflectionLinearUnder: (d: Vec3, most: number) => Vec3
  luminance: (c: Vec3) => number
}>(
  wgslModule(REFLECTION_TEXEL_WGSL),
  ['reflectionDenoised', 'reflectionLinear', 'reflectionLinearUnder', 'luminance'],
  SCOPE,
)

/** The `f32` next to `x` toward `up`'s side: one code of the space's value over or under it. */
function nextF32(x: number, up: boolean) {
  const bits = new Uint32Array(new Float32Array([x]).buffer)
  bits[0]! += up ? 1 : -1
  return new Float32Array(bits.buffer)[0]!
}

const near = (a: number, b: number, share = 1e-9) => Math.abs(a - b) <= share * Math.abs(b)

test('a radiance at the rays’ ceiling comes back whole from the denoiser’s space; one code under it, under it', () => {
  const grey: Vec3 = [CEILING, CEILING, CEILING]
  const d = reflectionDenoised(grey)
  // c / (1 + L·s): 40 / 5 = 8, at t = 0.8 of the pole.
  assert.ok(near(d[0], 8), `${d}`)
  const back = reflectionLinear(d)
  for (const k of [0, 1, 2]) assert.ok(near(back[k]!, CEILING), `${back}`)
  const under = nextF32(d[0], false)
  const below = luminance(reflectionLinear([under, under, under]))
  assert.ok(below < CEILING && near(below, CEILING, 1e-5), `${below}`)
})

test('one code over the ceiling, at the old pole and past it, a value comes back at the ceiling, its colour kept: never divided by the pole', () => {
  const over = nextF32(8, true)
  // The pole (t = 1), where the decode divided by 2⁻¹¹: 10 / 2⁻¹¹ = 20 480 times the range.
  for (const v of [over, 10, 15, 1e6]) {
    const back = reflectionLinear([v, v, v])
    assert.ok(near(luminance(back), CEILING, 1e-6), `${v}: ${back}`)
  }
  // A coloured overshoot: its luminance held at the ceiling, its channels in the same ratios.
  const coloured: Vec3 = [30, 6, 3]
  const back = reflectionLinear(coloured)
  assert.ok(near(luminance(back), CEILING, 1e-6), `${back}`)
  assert.ok(near(back[0] / back[1], 5) && near(back[1] / back[2], 2), `${back}`)
})

test('the traced translucency turns its values back under its own ceiling, and every value under a ceiling comes back as it went', () => {
  for (const most of [5, 40, 1000])
    for (const c of [0, 0.5, 3, most] as number[]) {
      const back = reflectionLinearUnder(reflectionDenoised([c, c, c]), most)
      assert.ok(near(back[0], c, 1e-9) || (c === 0 && back[0] === 0), `${most} ${c}: ${back}`)
    }
  // A value past the space's pole under a ceiling of 5: back at 5.
  assert.ok(near(luminance(reflectionLinearUnder([12, 12, 12], 5)), 5, 1e-6))
})
