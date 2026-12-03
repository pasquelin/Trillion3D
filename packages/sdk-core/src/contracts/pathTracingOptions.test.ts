// The view's path tracer settings: off by default, each read by its rule.
import test from 'node:test'
import assert from 'node:assert/strict'
import { PATH_TRACING_MEANINGS } from '../llm/pathTracingMeanings.ts'
import { resolveSetting, resolveSettings } from './settingRules.ts'
import { PATH_TRACING_RULES } from './pathTracingOptions.ts'

test('the path tracer is off, and its other settings hold their defaults', () => {
  const defaults = resolveSettings(PATH_TRACING_RULES, {})
  assert.equal(defaults.pathTracing, false)
  assert.equal(defaults.pathTracingPixelSamples, 2048)
  assert.equal(defaults.pathTracingBounceLimit, 32)
  assert.equal(defaults.pathTracingPackDepth, 6)
  assert.equal(defaults.pathTracingTileSize, 2048)
  assert.equal(defaults.pathTracingNoiseDrivenSampling, false)
  assert.equal(defaults.pathTracingNoiseDrivenSamplingTolerance, 0.001)
  assert.equal(defaults.pathTracingDenoiseKind, true)
  assert.equal(defaults.pathTracingHistoryDenoise, false)
  assert.equal(defaults.pathTracingHistoryDenoiseMode, 1)
  assert.equal(defaults.pathTracingPixelFilterWidth, 3)
  assert.equal(defaults.pathTracingGpuDrivenDispatch, false)
  assert.equal(defaults.pathTracingExactSky, -1)
  assert.equal(defaults.pathTracingSkyDepthTableSize, 512)
  assert.equal(defaults.pathTracingSkyDepthTableSamples, 16384)
  assert.equal(defaults.pathTracingSkyGround, false)
  assert.equal(defaults.pathTracingClosedFormTransmittance, true)
  assert.equal(defaults.pathTracingMarchStepLimit, 768)
  assert.equal(defaults.pathTracingVolumeSampleWeighting, 1)
  assert.equal(defaults.pathTracingDebugView, 'none')
  assert.equal(defaults.pathTracingDebugViewCap, 16)
  assert.equal(defaults.pathTracingDebugViewOcclusionRange, 2)
  assert.equal(defaults.pathTracingExactClouds, true)
  assert.equal(defaults.pathTracingCloudSkipMapSize, 512)
  assert.equal(defaults.pathTracingCloudSkipMapSamples, 64)
  assert.equal(defaults.pathTracingCloudSkipMapView, false)
  assert.equal(defaults.pathTracingCloudBounceMode, 1)
  assert.equal(defaults.pathTracingCloudRoughnessLimit, 0.05)
})

test('each takes what its rule says, and nothing else', () => {
  const rule = (field: keyof typeof PATH_TRACING_RULES) => PATH_TRACING_RULES[field]
  assert.equal(resolveSetting(rule('pathTracingBounceLimit'), 0), 0)
  for (const depth of [0, -1, -100])
    assert.equal(resolveSetting(rule('pathTracingPackDepth'), depth), depth)
  assert.throws(() => resolveSetting(rule('pathTracingPixelSamples'), 0), TypeError)
  assert.throws(() => resolveSetting(rule('pathTracingNoiseDrivenSamplingView'), 8), TypeError)
  assert.throws(() => resolveSetting(rule('pathTracingHistoryDenoiseMode'), 3), TypeError)
  assert.throws(() => resolveSetting(rule('pathTracingDenoiseNormalFrame'), 2), TypeError)
  assert.throws(() => resolveSetting(rule('pathTracingCloudBounceMode'), 3), TypeError)
  assert.throws(() => resolveSetting(rule('pathTracingVolumeSampleWeighting'), 2), TypeError)
  assert.throws(() => resolveSetting(rule('pathTracingDebugView'), 5), TypeError)
})

test('every setting has its meaning', () => {
  assert.deepEqual(
    Object.keys(PATH_TRACING_MEANINGS).sort(),
    Object.keys(PATH_TRACING_RULES).sort(),
  )
})
