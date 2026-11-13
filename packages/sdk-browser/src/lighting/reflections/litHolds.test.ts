// The last lit image a scene hit takes in place of the cache's light (`reflectionLitHolds`, `rayLightWgsl.ts`), run in JavaScript by
// `shaderRun`: it reads the texel the last image showed the hit's surface in (`reflectionPastShown`) — the pixel beside the one its place
// lies in where that one held another surface, as the antialiasing's jitter moves a small surface's edge —, weighed by the vignette; none
// where none of the nine showed it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { reflectionRayLightWgsl } from './rayLightWgsl.ts'

const SIZE = [96, 64]
const IDENTITY = new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])

/** What the hit at the centre of the screen takes, the last image having shown its surface as `shown` says, its place in texel
 *  (48, 32); and the texels the lit image was read at. */
function holds(shown: { texel: number[]; shown: boolean }) {
  const read: number[][] = []
  const light = shaderRun<{ reflectionLitHolds: (at: number[], N: number[], noise: number) => number[] }>(
    wgslModule(reflectionRayLightWgsl(1)),
    ['reflectionLitHolds'],
    {
      reflectionView: { traced: [1, 0, 0, 0], viewProj: IDENTITY, light: [0, 0.01, 0, 0], radiance: [...SIZE, 0, 1] },
      view: { viewport: [...SIZE, 0, 0] },
      hizOpaqueDepth: () => 0.5,
      worldAt: () => [0, 0, 0.5],
      surfaceLinearDepth: () => 1,
      reflectionLinearDepth: () => 1,
      viewToEye: () => [0, 0, 1],
      reflectionPast: () => ({ pixel: [48.5, 32.5], z: 0.5, valid: true }),
      reflectionHitVignette: () => 1,
      reflectionPastShown: () => shown,
      reflectionLitAt: (texel: number[]) => (read.push(texel), [2, 2, 2]),
    },
  ).reflectionLitHolds([0, 0, 0.5], [0, 0, 1], 0.5)
  return { light, read }
}

test('a scene hit takes the lit image at the texel the last image showed its surface in, the one beside its place where that one held another', () => {
  const beside = holds({ texel: [49, 32], shown: true })
  assert.deepEqual(beside.read, [[49, 32]])
  assert.deepEqual(beside.light, [2, 2, 2, 1])
  // None of the nine showed it: no lit image, nothing read.
  const none = holds({ texel: [48, 32], shown: false })
  assert.deepEqual([none.light, none.read], [[0, 0, 0, 0], []])
})
