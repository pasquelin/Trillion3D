// The view probes keep their light pre-exposed (#1679): every light of their chain is written multiplied by the image's pre-exposure
// (`preExposed`), what the last image kept is brought to this one's by the change (`spHistoryExposure`), and the lighting takes it
// out of the words it reads (`unPreExposed`). The shipped WGSL run as JavaScript (`shaderRun`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { packLight as packLightWgsl } from '../../../gpu/core/smallFloatWgsl.ts'
import { screenIndirectWgsl } from '../../../lighting/bounce/screen/indirectWgsl.ts'
import { occlusionShader } from './occlusionWgsl.ts'
import { temporalShader } from './temporalWgsl.ts'
import { traceSceneShader } from './traceSceneWgsl.ts'

type Vec3 = [number, number, number]
const near = (seen: number[], want: number[], share: number) =>
  seen.every((value, c) => Math.abs(value - want[c]!) <= share * Math.abs(want[c]!))

/** The scene stage's write of a ray's light at the pre-exposure `now`, and the light the word holds. */
function traced(now: number) {
  return shaderRun<{
    spTraceLight: (light: Vec3, texel: number[]) => number
    unpackLight: (word: number) => Vec3
  }>(traceSceneShader(8, [4, 4], false, [], undefined, false), ['spTraceLight', 'unpackLight'], {
    view: { preExposure: [now, 1, 0, 0] },
    // The dither's middle: the light as it is.
    spTargetDither: () => 0.5,
  })
}

test('a ray’s light is kept under the image’s pre-exposure: a light brighter than the small floats hold is not clipped', () => {
  // A red face under a bright sky: past the 11-11-10 float's greatest (65024) as the scene's light.
  const light: Vec3 = [193000, 9000, 9000]
  const now = 1e-3
  const { spTraceLight, unpackLight } = traced(now)
  const kept = unpackLight(spTraceLight(light, [0, 0]))
  assert.ok(
    near(
      kept.map((c) => c / now),
      light,
      0.02,
    ),
    `kept pre-exposed, read back whole: ${kept}`,
  )
})

test('a dark light keeps its precision: under a bright pre-exposure it is no longer under the small floats’ least steps', () => {
  // A dark corner under a strong exposure: a few millionths as the scene's light, under the 11-11-10 float's least normal.
  const light: Vec3 = [3e-6, 2e-6, 1e-6]
  const now = 4000
  const { spTraceLight, unpackLight } = traced(now)
  const kept = unpackLight(spTraceLight(light, [0, 0]))
  assert.ok(
    near(
      kept.map((c) => c / now),
      light,
      0.04,
    ),
    `the dark light read back within its float's step: ${kept}`,
  )
})

test('the history the last image kept is brought to this image’s pre-exposure, its occlusion as it is', () => {
  const run = (change: number) => {
    const { spKeptOf, packLight } = shaderRun<{
      spKeptOf: (h: object) => {
        light: Vec3
        rough: Vec3
        back: Vec3
        occlusion: number[]
        held: number
      }
      packLight: (rgb: Vec3) => number
    }>(temporalShader(1, [4, 2], false, 1), ['spKeptOf', 'packLight'], {
      sp: { projection: [1, change, 0, 0] },
      historyIn: {},
      spBentUnpack: () => [0, 0, 1, 0.5],
      textureLoad: () => [packLight([8, 4, 2]), packLight([2, 2, 2]), packLight([1, 1, 1]), 1],
    })
    return spKeptOf({ texel: [0, 0], weights: [1, 0, 0, 0], codes: [0, 0, 0, 0] })
  }
  const same = run(1)
  const darker = run(0.25)
  assert.deepEqual(same.light, [8, 4, 2])
  assert.deepEqual(darker.light, [2, 1, 0.5], 'four times darker: a quarter of the light')
  assert.deepEqual(darker.rough, [0.5, 0.5, 0.5])
  assert.deepEqual(darker.back, [0.25, 0.25, 0.25])
  assert.deepEqual(darker.occlusion, same.occlusion, 'the occlusion is no light')
})

test('the lighting reads the probes’ words out of the pre-exposure they are kept under', () => {
  const now = 0.25
  const { packLight } = shaderRun<{ packLight: (rgb: Vec3) => number }>(
    packLightWgsl,
    ['packLight'],
    {},
  )
  const words = [packLight([0.5, 0.25, 0.125]), packLight([1, 1, 1]), packLight([2, 2, 2]), 0]
  const { screenIndirectAt, screenRoughAt, screenBackAt } = shaderRun<{
    screenIndirectAt: (coord: number[]) => number[]
    screenRoughAt: (coord: number[]) => number[]
    screenBackAt: (coord: number[]) => number[]
  }>(screenIndirectWgsl(false), ['screenIndirectAt', 'screenRoughAt', 'screenBackAt'], {
    view: { preExposure: [now, 1, 0, 0] },
    screenIndirect: {},
    textureDimensions: () => [4, 4],
    textureLoad: () => words,
  })
  assert.deepEqual(screenIndirectAt([1, 1]).slice(0, 3), [2, 1, 0.5])
  assert.deepEqual(screenRoughAt([1, 1]), [4, 4, 4])
  assert.deepEqual(screenBackAt([1, 1]), [8, 8, 8])
})

test('the near bounce’s sample of the last image is held to the setting in that image’s pre-exposed light, then put under this image’s pre-exposure', () => {
  const shape = {
    downsample: 1,
    pyramid: false,
    power: 1,
    bentNormal: false,
    bitmask: false,
    rays: 0,
    gi: true,
    slope: 1,
  }
  const sample = (image: Vec3, previous: number, now: number, most = 1e9) =>
    shaderRun<{ spSampleColor: (at: number[], Q: Vec3, z: number) => Vec3 }>(
      occlusionShader(shape, [4, 4]),
      ['spSampleColor'],
      {
        sp: { frames: [0, 0, 0, 0], gi: [0, 0, most, 1] },
        view: { preExposure: [now, 1, 0, 0] },
        reflectionView: { radiance: [64, 64, 1, 1 / previous] },
        reflectionImage: {},
        interleavedGradientNoise: () => 0.5,
        spHitHistory: () => ({ texel: [0, 0], expected: [0, 0, 0, 1], speed: 0, kept: true }),
        spKeptDepth: () => 0.5,
        spDeviceGap: () => 0,
        textureLoad: () => [...image, 1],
      },
    ).spSampleColor([1, 1], [0, 0, 1], 0.5)
  assert.ok(
    near(sample([4, 2, 1], 2, 0.5), [1, 0.5, 0.25], 1e-6),
    'from a pre-exposure of 2 to 0.5',
  )
  assert.ok(near(sample([4, 2, 1], 1, 1), [4, 2, 1], 1e-6), 'the same pre-exposure: as it was')
  // The last image shows 40 under its pre-exposure of 2: held to 5 there, the scene's 2.5, this image's 1.25. The setting is no number
  // of the scene's light, where a daylight scene's samples were all held to almost nothing.
  assert.ok(near(sample([40, 20, 10], 2, 0.5, 5), [1.25, 0.625, 0.3125], 1e-6), 'held to 5')
})
