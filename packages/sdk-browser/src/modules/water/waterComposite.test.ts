// The water's reflection composite (`fsWaterComposite`), run as its shipped text runs over what the front layer traced: a pixel
// of water adds what its ray brought back, weighed on its reflectance, and nothing with the reflection off.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { blendShader } from '../../blend/shader.ts'
import { VIEW_KEY } from '../../blend/litView.fixture.ts'
import { waterWgsl } from './waterStageWgsl.ts'
import { WATER_REFLECTION_CODE } from './waterLayout.ts'

const WATER = blendShader(VIEW_KEY, { water: waterWgsl(VIEW_KEY) })
/** What the pixel's ray met: a red box; and the reflectance the pixel gives it. */
const TRACED = [0.8, 0.05, 0.02]
const REFLECTANCE = 0.5

/** The light the composite adds at a pixel over water `deep` metres deep, under the reflection technique `mode`. */
function added(mode: number, deep = 1) {
  const [depth, specular, normals, sun] = [{}, {}, {}, {}]
  const { fsWaterComposite } = shaderRun<{ fsWaterComposite: (position: number[]) => number[] }>(
    WATER,
    ['fsWaterComposite'],
    {
      uni: { viewport: [8, 8], viewFlags: 0, camPos: [0, 2, 0, 1] },
      // A private variable of the module, zero until its entry says it.
      surfaceModel: 0,
      water: { modes: [mode, 0, 0, 1], filters: [0, 1, 0, 0], bounds: [0, 0, 1, 1] },
      ...{ waterDepthTexture: depth, waterSpecular: specular, waterNormals: normals },
      ...{ waterSun: sun, discard: undefined },
      dpdxFine: () => 0,
      dpdyFine: () => 0,
      textureLoad: (of: object) =>
        of === depth
          ? 0.5
          : of === specular
            ? [5, 5, 5, 255]
            : of === sun
              ? [0, 0, 0]
              : [0, 1, 0, 0],
      waterLinearDepth: () => 4,
      waterWorldAt: () => [0, 0, 3],
      waterBehind: () => ({ depth: 4 + deep, weights: [1, 0, 0, 0], mask: [1, 1, 1, 1] }),
      forwardFront: () => true,
      forwardFrontTraced: () => TRACED,
      reflectionShare: (traced: number[]) => traced.map((c) => c * REFLECTANCE),
      preExposed: (c: number[]) => c,
    },
  )
  return fsWaterComposite([4.5, 4.5, 0.5, 1]).slice(0, 3)
}

test('the water adds what its traced ray met, by its reflectance', () => {
  for (const mode of [WATER_REFLECTION_CODE.enabled, WATER_REFLECTION_CODE.screenSpace])
    assert.deepEqual(
      added(mode),
      TRACED.map((c) => c * REFLECTANCE),
    )
})

test('the reflection fades out at the shore, and is none where it is off', () => {
  assert.deepEqual(
    added(WATER_REFLECTION_CODE.enabled, 0.25),
    TRACED.map((c) => (c * REFLECTANCE) / 2),
  )
  assert.deepEqual(added(WATER_REFLECTION_CODE.disabled), [0, 0, 0])
})
