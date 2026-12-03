// The ambient occlusion settings: their rules, their quality levels and where they draw.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AMBIENT_OCCLUSION_PRESET_LEVELS,
  AMBIENT_OCCLUSION_RULES,
  ambientOcclusionMode,
  resolveAmbientOcclusion,
} from './ambientOcclusionOptions.ts'
import { resolveSetting, resolveSettings, type SettingRule } from './settingRules.ts'

test('the ambient occlusion settings read by their rules with their defaults, its lengths in metres', () => {
  const values = resolveSettings(AMBIENT_OCCLUSION_RULES, {})
  // The defaults (intensity 0.5, radius 200 centimetres, fade 8000 and 5000 centimetres, power 2, bias 3,
  // quality 50, mip blend 0.6, scale 1.7, threshold 0.01) and the rows of the default quality level.
  assert.deepEqual(values, {
    ambientOcclusion: true,
    ambientOcclusionIntensity: 0.5,
    ambientOcclusionStaticShare: 1,
    ambientOcclusionRadius: 2,
    ambientOcclusionRadiusInWorldSpace: false,
    ambientOcclusionFadeDistance: 80,
    ambientOcclusionFadeRadius: 50,
    ambientOcclusionPower: 2,
    ambientOcclusionBias: 3,
    ambientOcclusionQuality: 50,
    ambientOcclusionMipBlend: 0.6,
    ambientOcclusionMipScale: 1.7,
    ambientOcclusionMipThreshold: 0.01,
    ambientOcclusionPassCount: -1,
    ambientOcclusionQualityCap: 100,
    ambientOcclusionCoarseLevelBias: 0.4,
    ambientOcclusionRadiusFactor: 1,
    ambientOcclusionWithViewProbes: false,
    // The pixel passes, the compute pass's smoothing on where it is made, the disc search and the horizon search's defaults: its own radius of 200 centimetres, two directions,
    // a 5 × 5 spatial filter, the thickness bias 0.5, both filters on, the temporal share 0.1.
    ambientOcclusionAsCompute: 0,
    ambientOcclusionAsComputeSoftening: true,
    ambientOcclusionAlgorithm: 'disc',
    ambientOcclusionHorizonNormals: false,
    ambientOcclusionHorizonFilterWidth: 5,
    ambientOcclusionHorizonThickness: 0.5,
    ambientOcclusionHorizonRadius: 2,
    ambientOcclusionHorizonAngles: 2,
    ambientOcclusionHorizonPauseJitter: false,
    ambientOcclusionHorizonDownsample: false,
    ambientOcclusionHorizonTemporal: true,
    ambientOcclusionHorizonSpatial: true,
    ambientOcclusionHorizonBlend: 0.1,
    // The ray-traced occlusion: left automatic (the volume decides, off), the volume's one sample, 200 centimetres and full intensity,
    // one-sided geometry and no mask test.
    rayTracedAmbientOcclusion: 'auto',
    rayTracedAmbientOcclusionAllowed: true,
    rayTracedAmbientOcclusionEnabled: false,
    rayTracedAmbientOcclusionSamplesPerPixel: -1,
    rayTracedAmbientOcclusionPostProcessSamplesPerPixel: 1,
    rayTracedAmbientOcclusionRadius: 2,
    rayTracedAmbientOcclusionIntensity: 1,
    rayTracedAmbientOcclusionTwoSidedGeometry: false,
    rayTracedAmbientOcclusionMaterials: false,
    rayTracedAmbientOcclusionDenoiser: true,
    rayTracedAmbientOcclusionDenoiserReconstructionSamples: 16,
    rayTracedAmbientOcclusionDenoiserPreConvolution: 2,
    rayTracedAmbientOcclusionDenoiserKernelSpreadFactor: 4,
    rayTracedAmbientOcclusionDenoiserTemporalAccumulation: true,
    rayTracedAmbientOcclusionDenoiserHistoryConvolutionSamples: 1,
    rayTracedAmbientOcclusionDenoiserHistoryConvolutionKernelSpreadFactor: 7,
  })
  for (const [field, value] of [
    ['ambientOcclusionIntensity', 1.5],
    ['ambientOcclusionPower', 0],
    ['ambientOcclusionMipBlend', 0.05],
    ['ambientOcclusionPassCount', 4],
    ['ambientOcclusionRadiusFactor', 20],
    ['ambientOcclusionAsCompute', 4],
    ['ambientOcclusionAlgorithm', 'unknown'],
    ['ambientOcclusionHorizonAngles', 17],
    ['ambientOcclusionHorizonBlend', -0.1],
    ['rayTracedAmbientOcclusion', 'maybe'],
    ['rayTracedAmbientOcclusionSamplesPerPixel', -2],
    ['rayTracedAmbientOcclusionPostProcessSamplesPerPixel', 0],
    ['rayTracedAmbientOcclusionIntensity', 1.5],
    ['rayTracedAmbientOcclusionDenoiserReconstructionSamples', 57],
    ['rayTracedAmbientOcclusionDenoiserPreConvolution', 5],
    ['rayTracedAmbientOcclusionDenoiserKernelSpreadFactor', -1],
  ] as const)
    assert.throws(
      () => resolveSetting<SettingRule>(AMBIENT_OCCLUSION_RULES[field], value),
      /must be/,
      field,
    )
})

test('the quality levels write the rows of the levels under the default one, the top level none', () => {
  // The default quality level is the top one: `max` writes nothing, `fine` the row of the level under it.
  assert.deepEqual(Object.keys(AMBIENT_OCCLUSION_PRESET_LEVELS), [
    'smooth',
    'balanced',
    'fine',
    'cinematic',
  ])
  assert.deepEqual(AMBIENT_OCCLUSION_PRESET_LEVELS.fine, {
    ambientOcclusionPassCount: -1,
    ambientOcclusionQualityCap: 100,
    ambientOcclusionCoarseLevelBias: 0.6,
    ambientOcclusionRadiusFactor: 1.5,
  })
  // The cinematic level, the row above the default one, writes the defaults and the horizon search's four directions.
  assert.deepEqual(AMBIENT_OCCLUSION_PRESET_LEVELS.cinematic, {
    ambientOcclusionPassCount: -1,
    ambientOcclusionQualityCap: 100,
    ambientOcclusionCoarseLevelBias: 0.4,
    ambientOcclusionRadiusFactor: 1,
    ambientOcclusionHorizonAngles: 4,
  })
})

test('the ambient occlusion’s quality picks its resolutions and its samples', () => {
  const settings = (
    options: Parameters<typeof resolveSettings<typeof AMBIENT_OCCLUSION_RULES>>[1],
  ) => resolveAmbientOcclusion(resolveSettings(AMBIENT_OCCLUSION_RULES, options))
  // The default quality 50: two resolutions, the medium samples; the radius scaled and in centimetres.
  const normal = settings({})
  assert.deepEqual(
    [normal.quality, normal.levels, normal.shaderQuality, normal.radiusCm, normal.enabled],
    [50, 2, 2, 200, true],
  )
  // Each step of the quality: over 35 and 70 a resolution more, over 5, 25, 55 and 75 a shape more.
  const at = (ambientOcclusionQuality: number) => {
    const { levels, shaderQuality } = settings({ ambientOcclusionQuality })
    return [levels, shaderQuality]
  }
  assert.deepEqual([0, 5, 6, 25, 26, 35, 36, 55, 56, 70, 71, 75, 76, 100].map(at), [
    [1, 0],
    [1, 0],
    [1, 1],
    [1, 1],
    [1, 2],
    [1, 2],
    [2, 2],
    [2, 2],
    [2, 3],
    [2, 3],
    [3, 3],
    [3, 3],
    [3, 4],
    [3, 4],
  ])
  // The ceiling holds the quality down; a negative one names it; the levels name the resolutions.
  assert.equal(
    settings({ ambientOcclusionQuality: 90, ambientOcclusionQualityCap: 60 }).quality,
    60,
  )
  assert.equal(settings({ ambientOcclusionQualityCap: -80 }).quality, 80)
  assert.equal(settings({ ambientOcclusionPassCount: 3 }).levels, 3)
  assert.equal(settings({ ambientOcclusionPassCount: 1, ambientOcclusionQuality: 100 }).levels, 1)
  // The radius scales, in centimetres.
  assert.equal(
    settings({ ambientOcclusionRadius: 3, ambientOcclusionRadiusFactor: 1.5 }).radiusCm,
    450,
  )
  // Nothing draws with the switch off, an intensity of 0, no resolution, or a radius under a tenth of a centimetre.
  for (const off of [
    { ambientOcclusion: false },
    { ambientOcclusionIntensity: 0 },
    { ambientOcclusionPassCount: 0 },
    { ambientOcclusionRadius: 0.001, ambientOcclusionRadiusFactor: 0.5 },
  ])
    assert.equal(settings(off).enabled, false, JSON.stringify(off))
  // The smooth level writes no resolution at all: the first level.
  assert.equal(settings(AMBIENT_OCCLUSION_PRESET_LEVELS.smooth).enabled, false)
  assert.equal(settings(AMBIENT_OCCLUSION_PRESET_LEVELS.balanced).enabled, true)
})

test('the compute pass makes one resolution at most, one where the setting leaves it to the quality, none where it asks none', () => {
  const settings = (
    options: Parameters<typeof resolveSettings<typeof AMBIENT_OCCLUSION_RULES>>[1],
  ) => resolveAmbientOcclusion(resolveSettings(AMBIENT_OCCLUSION_RULES, options))
  const compute = (options: object) => settings({ ambientOcclusionAsCompute: 1, ...options })
  assert.deepEqual(
    [
      { ambientOcclusionQuality: 90 },
      { ambientOcclusionPassCount: 3 },
      { ambientOcclusionPassCount: 0 },
    ].map((options) => compute(options).levels),
    [1, 1, 0],
  )
  assert.deepEqual(
    [0, 1, 3].map((value) => settings({ ambientOcclusionAsCompute: value }).compute),
    [false, true, true],
  )
})

test('the ambient occlusion draws where no global illumination is on, or occludes the probes’ light when asked and their own is off', () => {
  const on = resolveAmbientOcclusion(resolveSettings(AMBIENT_OCCLUSION_RULES, {}))
  const asked = resolveAmbientOcclusion(
    resolveSettings(AMBIENT_OCCLUSION_RULES, { ambientOcclusionWithViewProbes: true }),
  )
  const off = resolveAmbientOcclusion(
    resolveSettings(AMBIENT_OCCLUSION_RULES, { ambientOcclusionIntensity: 0 }),
  )
  assert.equal(ambientOcclusionMode(on, { bounce: false, nearOcclusion: true }), 'scene')
  assert.equal(ambientOcclusionMode(on, { bounce: false, nearOcclusion: false }), 'scene')
  // With the global illumination on, at whatever level of the view probes, the probes' near occlusion replaces it: nothing, by default.
  assert.equal(ambientOcclusionMode(on, { bounce: true, nearOcclusion: true }), 'none')
  assert.equal(ambientOcclusionMode(on, { bounce: true, nearOcclusion: false }), 'none')
  // Asked, and the probes' own occlusion off, it occludes their light; their own on, never.
  assert.equal(ambientOcclusionMode(asked, { bounce: true, nearOcclusion: false }), 'probes')
  assert.equal(ambientOcclusionMode(asked, { bounce: true, nearOcclusion: true }), 'none')
  assert.equal(ambientOcclusionMode(off, { bounce: false, nearOcclusion: false }), 'none')
})
