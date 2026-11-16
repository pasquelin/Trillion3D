// The view probes' levels: the default, each level's row, the detail trace over a level that allows it, the quality and update speed as the reference rounds them.

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_VIEW_PROBE_LEVEL,
  VIEW_PROBE_LEVEL_KNOBS,
  VIEW_PROBE_PRESET_LEVELS,
} from './viewProbeLevels.ts'
import { viewProbeSettings } from './viewProbeOptions.fixture.ts'

test('the view probes default to their ultra level with every pass on, and a level holds its own row', () => {
  assert.equal(DEFAULT_VIEW_PROBE_LEVEL, 'ultra')
  const settings = viewProbeSettings()
  const { values } = settings
  assert.deepEqual(
    [settings.level, settings.enabled, settings.downsampleFactor, settings.adaptiveProbes],
    ['ultra', true, 16, 8],
  )
  assert.deepEqual(
    [settings.tracingResolution, settings.gatherResolution, settings.irradianceFormat],
    [8, 8, 'sh3'],
  )
  assert.deepEqual(
    [
      values.viewProbeAdaptiveFraction,
      settings.spatialFilterPasses,
      values.viewProbeMaxRayIntensity,
    ],
    [0.5, 3, 10],
  )
  assert.deepEqual(
    [
      values.viewProbeScreenTraces,
      values.viewProbeImportanceSampling,
      values.viewProbeTemporal,
      settings.occlusion,
      values.viewProbeMaterialAO,
      values.viewProbeOcclusionTemporal,
    ],
    [true, true, true, true, true, true],
  )
  assert.deepEqual([values.viewProbeSceneTraces, values.viewProbeMaxTraceDistance], [true, 200])
  assert.deepEqual(
    [
      values.viewProbeSurfaceBias,
      values.viewProbeMinTraceDistance,
      values.viewProbeHistoryDistanceThreshold,
      values.viewProbeHistoryDistanceThresholdForFoliage,
      values.viewProbeRelativeSpeedThreshold,
    ],
    [0.05, 0.0001, 0.01, 0.03, 0.005],
  )
  assert.deepEqual([settings.fastUpdateInverseFraction, values.viewProbeMaxFastUpdate], [10, 0.9])
  assert.deepEqual(
    [
      settings.importanceLighting,
      values.viewProbeProbeRadianceHistory,
      values.viewProbeMinPdfToTrace,
      values.viewProbeSpatialFilterPositionWeightScale,
      values.viewProbeSpatialFilterMaxHitAngle,
    ],
    [true, true, 0.005, 1000, 10],
  )
  assert.deepEqual(
    [
      values.viewProbeDisocclusionMaxFrames,
      values.viewProbeDisocclusionFraction,
      values.viewProbeHistoryDepthTestThickness,
      values.viewProbeRelativeDepthThickness,
      values.viewProbeMaxIterations,
      values.viewProbeFixedJitterIndex,
      values.viewProbeFixedStateFrameIndex,
      values.stochasticLightingFixedStateFrameIndex,
      values.viewProbeNearOcclusionDownsampleFactor,
      values.viewProbeIntegrateDownsampleFactor,
    ],
    [4, 0.4, 0.005, 0.02, 50, -1, -1, -1, -1, 1],
  )
  // The reference's own defaults of the interpolation and the occlusion's search, units of the engine.
  assert.deepEqual(
    [
      values.viewProbeInterpolationDepthWeight,
      values.viewProbeInterpolationDepthWeightForFoliage,
      values.viewProbeInterpolationDepthWeightFallback,
      values.viewProbeOcclusionSteps,
      values.viewProbeOcclusionForegroundFraction,
      values.viewProbeOcclusionMaxAlbedo,
      values.viewProbeOcclusionClampScale,
      settings.occlusionSlices,
    ],
    [1, 0.25, 0.1, 3, 0.3, 0.5, 1, 2],
  )
})

test('each level holds its own row of the table, and true and false are the default level and off', () => {
  for (const level of ['high', 'ultra', 'cinematic'] as const) {
    const row = VIEW_PROBE_LEVEL_KNOBS[level]
    const at = viewProbeSettings({ viewProbes: level })
    assert.deepEqual(
      [at.downsampleFactor, at.adaptiveProbes, at.tracingResolution, at.irradianceFormat],
      [row.downsampleFactor, row.adaptiveProbes, row.tracingResolution, row.irradianceFormat],
      level,
    )
    assert.deepEqual(
      [at.stochasticInterpolation, at.occlusionSlices, at.bentNormal, at.enabled],
      [row.stochasticInterpolation, row.occlusionSlices, row.bentNormal, true],
      level,
    )
  }
  assert.deepEqual(
    (['high', 'ultra', 'cinematic'] as const).map(
      (level) => viewProbeSettings({ viewProbes: level }).downsampleFactor,
    ),
    [32, 16, 8],
  )
  // The first level lights nothing.
  assert.equal(viewProbeSettings({ viewProbes: 'off' }).enabled, false)
  // The level is read as the anti-aliasing's is: true the default level, false off.
  assert.equal(viewProbeSettings({ viewProbes: true }).level, DEFAULT_VIEW_PROBE_LEVEL)
  assert.deepEqual(
    [
      viewProbeSettings({ viewProbes: false }).level,
      viewProbeSettings({ viewProbes: false }).enabled,
    ],
    ['off', false],
  )
  // The presets below the top write the levels of the global illumination's quality rows: the lowest lights nothing, its bounce off too;
  // the medium one gathers by the diffuse grid over the high level; the cinematic preset writes the level of its name.
  assert.deepEqual(
    Object.values(VIEW_PROBE_PRESET_LEVELS).map((preset) => preset.viewProbes),
    ['off', 'high', 'high', 'cinematic'],
  )
  assert.equal(VIEW_PROBE_PRESET_LEVELS.balanced.finalGatherMethod, 'diffuseGrid')
  const medium = viewProbeSettings(
    Object.fromEntries(
      Object.entries(VIEW_PROBE_PRESET_LEVELS.balanced).filter(
        ([name]) => !name.startsWith('surfaceAtlas'),
      ),
    ),
  )
  assert.deepEqual(
    [
      medium.finalGather,
      medium.occlusionSlices,
      medium.occlusionDownsample,
      medium.occlusionForegroundPower,
      medium.occlusionFoliageStrength,
    ],
    ['diffuseGrid', 1, 1, 1.5, 1],
    'the medium row: one slice, no reduction, the foreground rejected by 1.5, foliage whole',
  )
  assert.equal(VIEW_PROBE_PRESET_LEVELS.smooth.bounce, false)
})

test('the near occlusion on the pixels with backface diffuse light is 0.7 at every level that casts, a setting replacing the row', () => {
  const strength = (options: Parameters<typeof viewProbeSettings>[0]) =>
    viewProbeSettings(options).occlusionFoliageStrength
  for (const level of ['high', 'ultra', 'cinematic'] as const)
    assert.equal(strength({ viewProbes: level }), 0.7, level)
  assert.equal(strength({ viewProbes: 'high', viewProbeOcclusionFoliageStrength: 0.4 }), 0.4)
  assert.equal(
    strength({ viewProbes: 'ultra', viewProbeOcclusionFoliageStrength: 0 }),
    0,
    'zero is a strength, not the row',
  )
})

test('the quality scales the rays and the tile, the update speed the history, each as the reference truncates and rounds it', () => {
  assert.equal(viewProbeSettings({ viewProbeQuality: 4 }).tracingResolution, 16)
  assert.equal(viewProbeSettings({ viewProbeQuality: 100 }).tracingResolution, 16)
  assert.equal(viewProbeSettings({ viewProbeQuality: 0.05 }).tracingResolution, 4)
  // The product of the square root of the quality and the rays is truncated, then rounded up to a power of two: 8.39 is 8 rays
  // a side, not 16, and 4.38 is 4, not 8.
  assert.equal(viewProbeSettings({ viewProbeQuality: 1.1 }).tracingResolution, 8)
  assert.equal(viewProbeSettings({ viewProbeQuality: 0.3 }).tracingResolution, 4)
  assert.equal(viewProbeSettings({ viewProbeQuality: 1.3 }).tracingResolution, 16)
  assert.equal(viewProbeSettings({ viewProbeQuality: 5.9 }).downsampleFactor, 16)
  assert.equal(viewProbeSettings({ viewProbeQuality: 6 }).downsampleFactor, 8)
  assert.deepEqual(
    [
      viewProbeSettings().values.viewProbeMaxRayDirections,
      viewProbeSettings({ viewProbeMaxRayDirections: 3 }).values.viewProbeMaxRayDirections,
    ],
    [8, 3],
  )
  assert.equal(viewProbeSettings({ viewProbeUpdateSpeed: 4 }).maxFramesAccumulated, 5)
  assert.equal(viewProbeSettings({ viewProbeUpdateSpeed: 1000 }).maxFramesAccumulated, 4)
  assert.equal(viewProbeSettings({ viewProbeUpdateSpeed: 0.001 }).maxFramesAccumulated, 14)
  // A history longer than fifteen frames is the reference's too: the count is coded as a share of it in four bits.
  assert.equal(
    viewProbeSettings({ viewProbeMaxFramesAccumulated: 30, viewProbeUpdateSpeed: 0.5 })
      .maxFramesAccumulated,
    42,
  )
  // The gather's side: the tracing one over the whole number nearest the inverse of the scale (2.5 rounds to 3: 8 / 3 is 2).
  const gather = (viewProbeGatherScale: number, viewProbeQuality = 1) =>
    viewProbeSettings({ viewProbeGatherScale, viewProbeQuality }).gatherResolution
  assert.deepEqual(
    [gather(1), gather(0.5), gather(0.4), gather(0.1), gather(0.5, 4)],
    [8, 4, 2, 1, 8],
  )
  // From one up, the tracing's side times the whole number nearest the scale, held to 16.
  assert.deepEqual([gather(2, 0.25), gather(2.4, 0.25), gather(3), gather(4)], [8, 8, 16, 16])
  // The light the rays follow needs the importance sampling on.
  assert.equal(
    viewProbeSettings({ viewProbeImportanceSampling: false }).importanceLighting,
    false,
  )
})
