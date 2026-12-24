// The view probes traced a share an image (`viewProbeAmortizedTracing`) and the rays guided where the light comes from
// (`viewProbeGuidedRays`): off by default, each resolved to what the kernels read (`tracePeriod`, `guidedRays`), the history of a guided
// image lengthened by the rays over those traced so its noise does not rise.

import test from 'node:test'
import assert from 'node:assert/strict'
import { viewProbeSettings } from './viewProbeOptions.fixture.ts'

test('off by default: every probe traced at every image, every texel its ray, the history as long as before', () => {
  const plain = viewProbeSettings({})
  assert.equal(plain.tracePeriod, 1)
  assert.equal(plain.guidedRays, 0)
  assert.equal(plain.maxFramesAccumulated, 10)
})

test('the amortized tracing traces a probe once in its period, a quarter by default, and none of it in the exact reference', () => {
  assert.equal(viewProbeSettings({ viewProbeAmortizedTracing: true }).tracePeriod, 4)
  const eight = { viewProbeAmortizedTracing: true, viewProbeAmortizedTracingPeriod: 8 }
  assert.equal(viewProbeSettings(eight).tracePeriod, 8)
  assert.equal(viewProbeSettings({ ...eight, viewProbeExactMode: true }).tracePeriod, 1)
  assert.equal(viewProbeSettings({ ...eight, viewProbes: 'off' }).tracePeriod, 1)
  assert.equal(viewProbeSettings({ viewProbeAmortizedTracingPeriod: 8 }).tracePeriod, 1)
  assert.throws(() => viewProbeSettings({ viewProbeAmortizedTracingPeriod: 1 }))
})

test('the guided rays trace their share of the octahedron, the history longer by the rays over them, with the importance sampling alone', () => {
  // The default level traces 8 rays a side: half of 64.
  const guided = viewProbeSettings({ viewProbeGuidedRays: true })
  assert.equal(guided.tracingResolution, 8)
  assert.equal(guided.guidedRays, 32)
  assert.equal(guided.maxFramesAccumulated, 20)
  const quarter = viewProbeSettings({ viewProbeGuidedRays: true, viewProbeGuidedRayShare: 0.25 })
  assert.equal(quarter.guidedRays, 16)
  assert.equal(quarter.maxFramesAccumulated, 40)
  const cinematic = { viewProbeGuidedRays: true, viewProbes: 'cinematic' as const }
  assert.equal(viewProbeSettings(cinematic).guidedRays, 128)
  // No importance sampling (the exact reference has none): every texel's ray, the history as it was.
  const plain = viewProbeSettings({ viewProbeGuidedRays: true, viewProbeImportanceSampling: false })
  assert.equal(plain.guidedRays, 0)
  assert.equal(plain.maxFramesAccumulated, 10)
  assert.equal(
    viewProbeSettings({ viewProbeGuidedRays: true, viewProbeExactMode: true }).guidedRays,
    0,
  )
})

test('the near occlusion, which traces as many rays guided or not, is held over the images asked', () => {
  const least = { viewProbeGuidedRays: true, viewProbeGuidedRayShare: 0.0625 }
  assert.equal(viewProbeSettings(least).maxFramesAccumulated, 160)
  assert.equal(viewProbeSettings(least).occlusionFramesAccumulated, 10)
  assert.equal(
    viewProbeSettings({ ...least, viewProbeUpdateSpeed: 4 }).occlusionFramesAccumulated,
    5,
  )
})

test('a period longer than the history is the history’s: past it, every pixel would read young and every probe be traced', () => {
  const period = (options: object) =>
    viewProbeSettings({ viewProbeAmortizedTracing: true, ...options }).tracePeriod
  const sixteen = { viewProbeAmortizedTracingPeriod: 16 }
  assert.equal(period(sixteen), 10)
  assert.equal(period({ viewProbeAmortizedTracingPeriod: 8, viewProbeUpdateSpeed: 4 }), 5)
  assert.equal(period({ viewProbeMaxFramesAccumulated: 3 }), 3)
  // Guided rays lengthen the history: the whole period fits it.
  assert.equal(period({ ...sixteen, viewProbeGuidedRays: true }), 16)
})
