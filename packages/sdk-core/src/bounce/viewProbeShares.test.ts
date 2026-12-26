// The view probes traced a share an image (`viewProbeAmortizedTracing`): off by default, resolved to what the kernels read (`tracePeriod`).

import test from 'node:test'
import assert from 'node:assert/strict'
import { viewProbeSettings } from './viewProbeOptions.fixture.ts'

test('off by default: every probe traced at every image', () => {
  assert.equal(viewProbeSettings({}).tracePeriod, 1)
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

test('a period longer than the history is the history’s: past it, every pixel would read young and every probe be traced', () => {
  const period = (options: object) =>
    viewProbeSettings({ viewProbeAmortizedTracing: true, ...options }).tracePeriod
  const sixteen = { viewProbeAmortizedTracingPeriod: 16 }
  assert.equal(period(sixteen), 10)
  assert.equal(period({ viewProbeAmortizedTracingPeriod: 8, viewProbeUpdateSpeed: 4 }), 5)
  assert.equal(period({ viewProbeMaxFramesAccumulated: 3 }), 3)
  // A history as long: the whole period fits it.
  assert.equal(period({ ...sixteen, viewProbeMaxFramesAccumulated: 16 }), 16)
})

test('probes that gather more texels than they trace rays are all traced: a reused ray copies one texel of theirs', () => {
  const at = (viewProbeGatherScale: number) =>
    viewProbeSettings({ viewProbeAmortizedTracing: true, viewProbeGatherScale }).tracePeriod
  assert.deepEqual([0.5, 1, 1.4, 1.5, 2].map(at), [4, 4, 4, 1, 1])
  // The gather held to the tracing's own sixteen a side: as many texels as rays.
  const wide = { viewProbeAmortizedTracing: true, viewProbeQuality: 4, viewProbeGatherScale: 2 }
  assert.equal(viewProbeSettings(wide).tracePeriod, 4)
})
