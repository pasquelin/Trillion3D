import test from 'node:test'
import assert from 'node:assert/strict'
import { DEPTH_LAYER_BIAS_UNITS, depthLayerUnits } from './depthLayer.ts'
import { assertFormat } from '../contracts/cache.ts'
import {
  CLUSTERED_BLEND_FORMAT_VERSION,
  FORMAT_VERSION,
  PREVIOUS_CLUSTERED_BLEND_FORMAT_VERSION,
  PREVIOUS_FORMAT_VERSION,
} from '../contracts/base.ts'

// Behavior 14: depthLayerUnits returns 0 for 0/undefined/negative and 16 × layer otherwise
test('depthLayerUnits returns 0 for undefined or non-positive layers', () => {
  assert.equal(depthLayerUnits(undefined), 0)
  assert.equal(depthLayerUnits(0), 0)
  assert.equal(depthLayerUnits(-1), 0)
  assert.equal(depthLayerUnits(-100), 0)
  assert.equal(depthLayerUnits(NaN), 0)
  assert.equal(depthLayerUnits(Infinity), 0)
})

test('depthLayerUnits computes a positive magnitude for positive layers', () => {
  assert.equal(depthLayerUnits(1), DEPTH_LAYER_BIAS_UNITS)
  assert.equal(depthLayerUnits(2), 2 * DEPTH_LAYER_BIAS_UNITS)
  assert.equal(depthLayerUnits(5), 5 * DEPTH_LAYER_BIAS_UNITS)
  assert.equal(depthLayerUnits(15), 15 * DEPTH_LAYER_BIAS_UNITS)
  assert.equal(depthLayerUnits(16), 15 * DEPTH_LAYER_BIAS_UNITS) // Capped at 15
  assert.equal(depthLayerUnits(1000), 15 * DEPTH_LAYER_BIAS_UNITS) // Capped at 15
})

// Behavior 12: assertFormat accepts the two formats this runtime reads, and refuses every other —
// the constants decide, so raising them cannot leave a stale number passing here.
test('assertFormat accepts the format this runtime reads', () => {
  assert.doesNotThrow(() => assertFormat(FORMAT_VERSION))
})

test('assertFormat accepts the clustered-blend format', () => {
  assert.doesNotThrow(() => assertFormat(CLUSTERED_BLEND_FORMAT_VERSION))
})

test('assertFormat reads the two formats before them, written under the names before the rename', () => {
  assert.doesNotThrow(() => assertFormat(PREVIOUS_FORMAT_VERSION))
  assert.doesNotThrow(() => assertFormat(PREVIOUS_CLUSTERED_BLEND_FORMAT_VERSION))
})

test('assertFormat rejects every format below the earliest it reads', () => {
  for (let version = 1; version < PREVIOUS_FORMAT_VERSION; version++)
    assert.throws(() => assertFormat(version), /cache format/i)
})

test('assertFormat rejects unknown versions', () => {
  assert.throws(() => assertFormat(999), /cache format/i)
  assert.throws(() => assertFormat(0), /cache format/i)
  assert.throws(() => assertFormat(-1), /cache format/i)
})
