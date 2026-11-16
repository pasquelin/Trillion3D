// The probe cache's lit attempt: the marked atlas asked before the lists, within the ledger's budget.
import test from 'node:test'
import assert from 'node:assert/strict'
import { viewProbeSettings } from '../../../../sdk-core/src/bounce/viewProbeOptions.fixture.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  type CacheKernels,
  cacheLitRefusalWaits,
  type CacheWiring,
  createProbeCache,
} from '../../modules/bounce/kit.fixture.ts'
import { cacheTraceBytes } from './cache/cacheLayout.ts'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'
import { litAttempt } from './probeCacheLit.fixture.ts'

test('the lit attempt asks the marked atlas before the lists: a tight budget where the plain atlas fits alone traces plain at once, with no list made', () => {
  const out = litAttempt(cacheTraceBytes(8, WORD_LIGHT_FORMAT) + 1)
  assert.equal(out.calls.admit, 0, 'no list allocated')
  assert.equal(out.state.hitShaded, undefined)
  assert.ok(out.out.trace.splat, 'the plain trace went through the triangles on the first image')
  assert.equal(out.out.imprints, true)
  assert.equal(
    cacheLitRefusalWaits(out.state.litRefusal, 1000),
    true,
    'the marks refusal is recorded',
  )
})

test('the plain atlas refused too: no list allocation and no wait for the hit shading', () => {
  const out = litAttempt(1)
  assert.equal(out.calls.admit, 0)
  assert.equal(out.state.litRefusal, undefined)
})

test('the lists refused after the marked atlas is held: the held atlas serves the plain trace and the refusal is recorded', () => {
  const out = litAttempt(cacheTraceBytes(8, WORD_LIGHT_FORMAT, true) + 1)
  assert.equal(out.calls.admit, 1)
  assert.equal(out.state.hitShaded, undefined)
  assert.ok(out.out.trace.splat)
  assert.ok(out.state.traceAtlas?.marks, 'the marked atlas is the one traced into')
  assert.equal(cacheLitRefusalWaits(out.state.litRefusal, 1000), true)
})

test('room for both: the lit trace runs with its lists', () => {
  const out = litAttempt(1e12)
  assert.equal(out.out.imprints, false)
  assert.ok(out.out.trace.lit)
  assert.ok(out.state.hitShaded)
})

test('the cache reports an image undecided only after a decision that wanted the hit shading, and decided again once the settings no longer cast through the triangles', () => {
  const { device } = fakeDevice({
    limits: { maxTextureDimension2D: 8192, maxTextureArrayLayers: 256 },
  })
  const cache = createProbeCache(
    device,
    { light: 'r32uint', kernels: {} as CacheKernels },
    { slots: 1 << 20 } as unknown as CacheWiring,
    () => undefined,
  )
  const on = viewProbeSettings({ viewProbeProbeCacheHardwareRayTracing: true })
  const off = viewProbeSettings({ viewProbeProbeCacheHardwareRayTracing: false })
  const lit = {
    settings: {
      probes: true,
      direct: true,
      skylight: true,
      shadowMode: 1,
      bounces: 1,
      refractions: 0,
    },
  } as never
  assert.equal(cache.undecided(on, undefined), false, 'nothing decided yet')
  cache.follow(on, 1, lit)
  assert.equal(cache.undecided(on, undefined), true, 'wanted, no information')
  assert.equal(cache.undecided(on, lit), false)
  assert.equal(cache.undecided(off, undefined), false, 'not casting through the triangles')
  cache.follow(on, 1, null)
  assert.equal(cache.undecided(on, undefined), false, 'the settings said no')
})
