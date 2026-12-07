// The short-range illumination's clamp (`viewProbeNearBounceMaxRayIntensity`, `spSampleColor`): a number of the last image's
// pre-exposed light, as the setting says, not of the scene's light, where a daylight scene's samples were all held to almost nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { occlusionShader } from './occlusionWgsl.ts'

type Vec3 = [number, number, number]
const near = (seen: number[], want: number[], share: number) =>
  seen.every((value, c) => Math.abs(value - want[c]!) <= share * Math.abs(want[c]!))

test('the most a near bounce sample adds is a number of the last image’s pre-exposed light, as the setting says', () => {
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
  const { spSampleColor } = shaderRun<{
    spSampleColor: (at: number[], Q: Vec3, z: number) => Vec3
  }>(occlusionShader(shape, [4, 4]), ['spSampleColor'], {
    sp: { frames: [0, 0, 0, 0], gi: [0, 0, 5, 1] },
    view: { preExposure: [0.5, 1, 0, 0] },
    reflectionView: { radiance: [64, 64, 1, 1 / 2] },
    reflectionImage: {},
    interleavedGradientNoise: () => 0.5,
    spHitHistory: () => ({ texel: [0, 0], expected: [0, 0, 0, 1], speed: 0, kept: true }),
    spKeptDepth: () => 0.5,
    spDeviceGap: () => 0,
    textureLoad: () => [40, 20, 10, 1],
  })
  // The last image shows 40 under its pre-exposure of 2: held to 5 there, the scene's 2.5, this image's 1.25.
  assert.ok(near(spSampleColor([1, 1], [0, 0, 1], 0.5), [1.25, 0.625, 0.3125], 1e-6))
})
