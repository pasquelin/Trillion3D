// The view probes' switches, ranges and refusals, and the probe cache's settings: the rows of a level and the update speed's reach.

import test from 'node:test'
import assert from 'node:assert/strict'
import { viewProbeSettings } from './viewProbeOptions.fixture.ts'

test('a switch off, or an occlusion of no strength, leaves its pass out; a value a rule does not take is refused', () => {
  assert.equal(viewProbeSettings({ viewProbeSpatialFilter: false }).spatialFilterPasses, 0)
  assert.equal(viewProbeSettings({ viewProbeSpatialFilterPasses: 5 }).spatialFilterPasses, 5)
  // The reference's filter runs where its kernel is above zero: the number of passes is not capped.
  assert.equal(viewProbeSettings({ viewProbeSpatialFilterKernel: 0 }).spatialFilterPasses, 0)
  assert.equal(viewProbeSettings({ viewProbeSpatialFilterPasses: 12 }).spatialFilterPasses, 12)
  assert.equal(viewProbeSettings({ viewProbeNearOcclusion: false }).occlusion, false)
  assert.equal(viewProbeSettings({ viewProbeOcclusionIntensity: 0 }).occlusion, false)
  // Where the reference takes any value, so does the setting: no invented range.
  assert.equal(
    viewProbeSettings({ viewProbeAdaptiveFraction: 2 }).values.viewProbeAdaptiveFraction,
    2,
  )
  assert.equal(
    viewProbeSettings({ viewProbeDisocclusionMaxFrames: 0 }).values
      .viewProbeDisocclusionMaxFrames,
    0,
  )
  assert.equal(
    viewProbeSettings({ viewProbeMaxIterations: 0 }).values.viewProbeMaxIterations,
    0,
  )
  for (const refused of [
    { viewProbes: 'extreme' },
    { viewProbeQuality: 0 },
    { viewProbeSpatialFilterPasses: -1 },
    { viewProbeMaxFramesAccumulated: 0 },
    { viewProbeMaxRayDirections: 0 },
    { viewProbeOcclusionIntensity: 2 },
    { viewProbeMaxFastUpdate: 2 },
    { viewProbeFastUpdateFraction: 0 },
    { viewProbeOcclusionForegroundPower: 100 },
    { viewProbeSurfaceBias: 0 },
    { viewProbeSurfaceBias: 1.5 },
    { viewProbeMaxTraceDistance: 0 },
    { viewProbeMaxTraceDistance: 10486 },
    { viewProbeGatherScale: 4.5 },
    { viewProbeGatherScale: 0.05 },
    { viewProbeSpatialFilterMaxHitAngle: 0 },
    { viewProbes: 'ultra ' },
  ])
    assert.throws(() => viewProbeSettings(refused as never), TypeError, JSON.stringify(refused))
})

test("the probe cache: its maps' side and its probes' budget are a level's row (the update speed taken in, from a half to four), the reference's settings its options, and no level that casts none reads it", () => {
  const rows = (level: 'high' | 'ultra' | 'cinematic') => {
    const { resolution, budget } = viewProbeSettings({ viewProbes: level }).cache
    return [resolution, budget]
  }
  assert.deepEqual(
    [rows('high'), rows('ultra'), rows('cinematic')],
    [
      [16, 100],
      [32, 150],
      [32, 350],
    ],
  )
  const speed = (viewProbeUpdateSpeed: number) =>
    viewProbeSettings({ viewProbeUpdateSpeed }).cache.budget
  assert.deepEqual([speed(1), speed(2), speed(100), speed(0.01)], [150, 300, 600, 75])
  const cache = viewProbeSettings().cache
  assert.deepEqual(
    [cache.tiles, cache.filter, cache.filterAngle, cache.mipmaps, cache.skyVisibility],
    ['automatic', true, 0.2, 1, false],
  )
  assert.deepEqual([cache.downsampleSq, cache.supersampleSq], [1600, 0])
  assert.equal(
    viewProbeSettings({ viewProbeProbeCacheSupersampleDistance: 15 }).cache.supersampleSq,
    225,
  )
  assert.equal(viewProbeSettings().values.viewProbeProbeCacheReprojectionRadiusScale, 1.5)
  // The probes nothing reads are kept 8 frames; where no view probe is cast the cells are marked from one pixel in 2 × 2 of the image.
  assert.deepEqual(
    [cache.framesToKeepProbes, cache.markDownsample, cache.interpolateDownsample],
    [8, 2, 2],
  )
  assert.equal(
    viewProbeSettings({ viewProbeProbeCacheFramesToKeepProbes: 0 }).cache.framesToKeepProbes,
    0,
  )
  // Read by the view probes of a level that casts, while the switch is on; the world's probes keep a row of the finest casting level.
  const read = (options: object) => viewProbeSettings(options).probeCache
  assert.deepEqual(
    [read({}), read({ viewProbeProbeCache: false }), read({ viewProbes: 'off' })],
    [true, false, false],
  )
  assert.equal(viewProbeSettings({ viewProbes: 'off' }).cache.resolution, 16)
  for (const refused of [
    { viewProbeProbeCacheMipmaps: 0 },
    { viewProbeProbeCacheMipmaps: 4 },
    { viewProbeProbeCacheMipmaps: 1.5 },
    { viewProbeProbeCacheTraceTiles: 'both' },
    { viewProbeProbeCacheTraceTiles: 'adaptive' },
    { viewProbeProbeCacheFilterHitAngle: 0 },
    { viewProbeProbeCacheDownsampleDistance: -1 },
    { viewProbeProbeCacheReprojectionRadiusScale: -1 },
    { viewProbeProbeCacheFramesToKeepProbes: -1 },
    { viewProbeProbeCacheFramesToKeepProbes: 1.5 },
    { viewProbeMarkDownsampleFactor: 0 },
    { viewProbeMarkDownsampleFactor: 9 },
    { viewProbeInterpolateDownsampleFactor: 3 },
    { viewProbeTranslucencyReflectionsMarkDownsampleFactor: 0 },
    { viewProbeTranslucencyReflectionsMarkDownsampleFactor: 2.5 },
    { viewProbeTranslucencyReflectionsClipmapFadeSize: 0 },
    { viewProbeTranslucencyReflectionsClipmapFadeSize: 17 },
  ])
    assert.throws(() => viewProbeSettings(refused as never), TypeError, JSON.stringify(refused))
})

test('the options the reference leaves off carry its defaults: the probes’ temporal filter and extra ambient occlusion are off, the gather holds one level, the hair and unlit hits are kept', () => {
  const { values } = viewProbeSettings()
  assert.deepEqual(
    [
      values.viewProbeTemporalFilterProbes,
      values.viewProbeTemporalFilterProbesHistoryWeight,
      values.viewProbeExtraAmbientOcclusion,
      values.viewProbeExtraAmbientOcclusionMaxDistance,
      values.viewProbeExtraAmbientOcclusionExponent,
      values.viewProbeGatherNumMips,
      values.viewProbeSkipHairHits,
      values.viewProbeSkipUnlitHits,
      values.viewProbeScreenTracesHairBias,
      values.viewProbeSkylightLeakingRoughness,
      values.viewProbeFullSkylightLeakingDistance,
      values.viewProbeHeightFogOnGI,
    ],
    [false, 0.5, false, 5, 0.5, 1, false, false, 0.02, 0.3, 10, false],
  )
  const settings = viewProbeSettings()
  assert.deepEqual(
    [settings.temporalFilterProbes, settings.extraAo, settings.gatherMips],
    [false, false, 1],
  )
})

test('the temporal filter of the probes and the extra ambient occlusion need a level that casts; the levels of the gather are the number asked, however its side halves', () => {
  const on = {
    viewProbeTemporalFilterProbes: true,
    viewProbeExtraAmbientOcclusion: true,
  } as const
  const ultra = viewProbeSettings(on)
  assert.deepEqual([ultra.temporalFilterProbes, ultra.extraAo], [true, true])
  const off = viewProbeSettings({ ...on, viewProbes: 'off' })
  assert.deepEqual(
    [off.temporalFilterProbes, off.extraAo],
    [false, false],
    'a level that casts no probe',
  )
  // The levels asked are the levels made, whatever the side the gather has; a request of none, or of more than the texture holds, is refused.
  assert.equal(viewProbeSettings({ viewProbeGatherNumMips: 2 }).gatherMips, 2)
  assert.equal(viewProbeSettings({ viewProbeGatherNumMips: 3 }).gatherMips, 3)
  assert.equal(viewProbeSettings({ viewProbeGatherNumMips: 9 }).gatherMips, 9)
  assert.equal(
    viewProbeSettings({ viewProbeGatherNumMips: 2, viewProbeGatherScale: 0.2 }).gatherMips,
    2,
  )
  assert.throws(() => viewProbeSettings({ viewProbeGatherNumMips: 0 }), TypeError)
  // A level that casts no probe holds one level of gather, whatever is asked: no mip texture is made, no atlas refused for them.
  assert.equal(
    viewProbeSettings({ viewProbes: 'off', viewProbeGatherNumMips: 5 }).gatherMips,
    1,
  )
  // A probe's square of the finest level (the gather plus a border of 2 ** levels) must fit the 8192 texels of a texture on any device.
  assert.equal(viewProbeSettings({ viewProbeGatherNumMips: 12 }).gatherMips, 12)
  assert.throws(() => viewProbeSettings({ viewProbeGatherNumMips: 13 }), TypeError)
})

test('the near occlusion is searched at the setting’s reduction, else the level’s; at the image’s size where applied in the integration or not blended with its history', () => {
  const downsample = (options: object) => viewProbeSettings(options).occlusionDownsample
  assert.equal(downsample({ viewProbes: 'high' }), 2, 'the level’s row')
  assert.equal(downsample({ viewProbes: 'ultra' }), 1, 'the level’s row')
  assert.equal(downsample({ viewProbes: 'ultra', viewProbeNearOcclusionDownsampleFactor: 2 }), 2)
  assert.equal(downsample({ viewProbes: 'high', viewProbeNearOcclusionDownsampleFactor: 1 }), 1)
  assert.equal(
    downsample({ viewProbes: 'ultra', viewProbeNearOcclusionDownsampleFactor: 0 }),
    1,
    'held to one',
  )
  assert.equal(
    downsample({ viewProbes: 'high', viewProbeNearOcclusionApplyDuringIntegration: true }),
    1,
    'the integration is at the size of the image',
  )
  assert.equal(
    downsample({ viewProbes: 'high', viewProbeOcclusionTemporal: false }),
    1,
    'no temporal pass to filter the fewer texels',
  )
})

test("a setting of the level's row replaces it where it is given, and a negative one names the row's", () => {
  const level = viewProbeSettings({ viewProbes: 'ultra' })
  const given = viewProbeSettings({
    viewProbes: 'ultra',
    viewProbeDownsampleFactor: 32,
    viewProbeTracingResolution: 4,
    viewProbeNumAdaptiveProbes: 16,
    viewProbeFullResolutionJitterWidth: 0.25,
    viewProbeOcclusionSlices: 1,
    viewProbeOcclusionForegroundPower: 0.05,
    viewProbeOcclusionPyramid: 1,
    viewProbeIrradianceFormat: 'octahedral',
  })
  assert.deepEqual(
    [given.downsampleFactor, given.adaptiveProbes, given.occlusionSlices, given.occlusionPyramid],
    [32, 16, 1, true],
  )
  assert.deepEqual(
    [given.jitterWidth, given.occlusionForegroundPower],
    [0.25, 0.1],
    'the power is held to 0.1 at least',
  )
  assert.equal(given.irradianceFormat, 'octahedral')
  assert.deepEqual(
    [level.downsampleFactor, level.adaptiveProbes, level.occlusionSlices, level.occlusionPyramid],
    [16, 8, 2, false],
  )
  assert.equal(level.irradianceFormat, 'sh3')
  assert.equal(
    viewProbeSettings({ viewProbes: 'high', viewProbeIrradianceFormat: 'sh3' })
      .irradianceFormat,
    'sh3',
  )
})
