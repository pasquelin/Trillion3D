// The screen's indirect light takes a face's light on the side it shows alone (#1679). A wall behind a blue block casts rays that
// reach the block from behind: the image holds the block's front face there, lit by the lamp the wall does not see. Read as the light
// met, it stained the wall round the block past the path-traced light. Such a ray has no answer in the image: it takes the light
// every unanswered ray takes.
//
// Mutant, red: `leavesFace` answering false (`diffuseWgsl.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { diffuseWgsl } from './diffuseWgsl.ts'

type V = number[]

/** The light of a cast along `viewDir` that ends, when `found`, on a pixel of normal `N`, its light [1, 1, 1]. */
function met(N: V, viewDir: V, found = true) {
  const { lightMet } = shaderRun<{ lightMet: (marched: object, viewDir: V) => V }>(
    diffuseWgsl(4),
    ['lightMet'],
    {
      ssView: {
        size: [320, 180, 1 / 320, 1 / 180],
        reduced: [1, 1, 0, 0],
        reducedLimit: [1, 1, 1, 0],
        worldToView: new Mat([...IDENTITY_MATRIX4]),
      },
      colorImage: {},
      colorSampler: {},
      surfaceNormals: { size: [320, 180], load: () => [...N, 1] },
      unPreExposed: (light: V) => light,
      textureSampleLevel: () => [1, 1, 1, 1],
    },
  )
  return lightMet({ hit: [0.5, 0.5, 0.5], level: 0, found, uncertain: false }, viewDir)
}

test('a ray that reaches a block from behind takes none of the light of the face the image shows', () => {
  const front = [0, 0, 1]
  assert.deepEqual(met(front, [0.6, 0, 0.8]), [0, 0, 0, 0], 'from the wall behind it')
  assert.deepEqual(met(front, [0.6, 0, -0.8]), [0.5, 0.5, 0.5, 1], 'from before it')
})

test('a surface of no normal still gives its light, and a ray that met nothing none', () => {
  assert.equal(met([0, 0, 0], [0, 0, 1])[3], 1)
  assert.deepEqual(met([0, 0, 1], [0, 0, -1], false), [0, 0, 0, 0])
})
