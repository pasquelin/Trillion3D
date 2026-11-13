// How the reflections' accumulation reads a history in the last image (`temporalHistory`, run in JavaScript by `shaderRun`): the
// texels it loads and what it makes of them — a still view's point, on a texel's centre, takes that texel alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_TEMPORAL_WGSL } from './temporalWgsl.ts'

type Vec2 = [number, number]
type Read = { radiance: number[]; moment: number; count: number; valid: boolean }

const SIZE: Vec2 = [64, 32]
/** A history texel as the stand-ins below tell it: its grey radiance, whether it holds, its moment, its count, its depth. */
type Texel = [number, number, number, number, number]
/** The history the tests write: texel (x, y) of radiance 1 + x + y / 100, moment 0.5, seven images, at a depth of 10. */
const field = ([x, y]: number[]): Texel => [1 + x + y / 100, 1, 0.5, 7, 10]

/** The history read at `S` (pixels of the last image, a texel's centre at its index and a half), from the surface (`surface`)
 *  or the hit, over the texels `texel` gives; and the texels loaded. */
function readAt(S: Vec2, surface = false, texel: (at: number[]) => Texel = field) {
  const loads: number[][] = []
  const { temporalHistory } = shaderRun<{
    temporalHistory: (...args: unknown[]) => Read
  }>(wgslModule(REFLECTION_TEMPORAL_WGSL), ['temporalHistory'], {
    reflectionView: { radiance: [...SIZE, 0, 0], jitter: [0, 0, 0, 0], denoise: [12, 1, 0.03, 10] },
    historyIn: {},
    textureLoad: (_: object, at: number[]) => (loads.push([at[0], at[1]]), texel(at)),
    historyValid: (t: Texel) => t[1] > 0,
    texelRadiance: (t: Texel) => [t[0], t[0], t[0]],
    historyMoment: (t: Texel) => t[2],
    historyCount: (t: Texel) => t[3],
    historyDepth: (t: Texel) => t[4],
    reflectionDenoised: (c: number[]) => c,
    reflectionLinearDepth: () => 10,
  })
  // The clip position, `w` one, whose device position is the pixel `S`.
  const clip = [(S[0] / SIZE[0]) * 2 - 1, 1 - (S[1] / SIZE[1]) * 2, 0.5, 1]
  return { read: temporalHistory(clip, [0, 0, 0], surface, [0, 0, 1], [0, 0, 1], 0.5), loads }
}

test('a still view’s point, within 1/256 of a pixel of a texel’s centre, reads that texel alone, bit for bit: one load, not four', () => {
  for (const surface of [false, true]) {
    const { read, loads } = readAt([20.5 + 1e-4, 10.5 - 1e-4], surface)
    assert.deepEqual(loads, [[20, 10]], 'one texel')
    assert.deepEqual(read, { radiance: [21.1, 21.1, 21.1], moment: 0.5, count: 7, valid: true })
  }
  // The surface's history refuses a texel whose depth is not the surface's, alone as among four.
  const far = readAt([20.5, 10.5], true, (at) => [...field(at).slice(0, 4), 20] as Texel)
  assert.equal(far.read.valid, false)
})

test('a point a third of a pixel off a texel’s centre reads its four texels, weighed as they lie', () => {
  const { read, loads } = readAt([20.5 + 1 / 3, 10.5])
  assert.equal(loads.length, 4)
  // Along x a third of the way from texel 20 to 21: 21.1 + 1/3.
  assert.ok(Math.abs(read.radiance[0] - (21.1 + 1 / 3)) < 1e-9, `${read.radiance}`)
})
