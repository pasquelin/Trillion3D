import test from 'node:test'
import assert from 'node:assert/strict'
import { PAGED_SHADOW_DEFAULT_SHADOWS } from '../pagedShadow/mapSettings.ts'
import { PAGED_SHADOW_UNIT_PER_CM } from '../pagedShadow/constants.ts'
import { CLASSIC_VEC4S, writeClassicView } from './classicView.ts'

test('the block holds a sun a slot, the biases and the view’s words, in the shader’s units', () => {
  const out = new Float32Array(4 * CLASSIC_VEC4S + 4)
  writeClassicView(out, 2, {
    suns: [{ mapId: 8192 }],
    settings: PAGED_SHADOW_DEFAULT_SHADOWS,
    nearCentimetres: 10,
    cascadeResolution: PAGED_SHADOW_DEFAULT_SHADOWS.shadowCascadeMaxResolution,
  })
  const at = 2
  // The sun: 400 m, three times as long a cascade each, a tenth fade, four cascades.
  assert.ok(Math.abs(out[at]! - 40000 * PAGED_SHADOW_UNIT_PER_CM) < 1e-4)
  assert.deepEqual([out[at + 1], out[at + 3], out[at + 4]], [3, 4, 8192])
  assert.equal(out[at + 2], Math.fround(0.1))
  // An empty slot holds no map.
  assert.equal(out[at + 8 + 4], -1)
  // The biases: the sun's, the point light's, the spot's, then the user bias and the near plane.
  assert.deepEqual([out[at + 64], out[at + 66], out[at + 67]], [10, Math.fround(0.9), 2048])
  assert.ok(Math.abs(out[at + 68]! - 0.02) < 1e-6)
  assert.equal(out[at + 75], 0.5)
  assert.ok(Math.abs(out[at + 76]! - 10 * PAGED_SHADOW_UNIT_PER_CM) < 1e-6)
  // The words past the block are untouched.
  assert.equal(out[2 + 4 * CLASSIC_VEC4S], 0)
})
