// The diffuse grid's cache: the levels and pool its settings name, the settings its cache follows, and the extents of its irradiance and occlusion maps.

import test from 'node:test'
import assert from 'node:assert/strict'
import { viewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.fixture.ts'
import { probePoolOf, probeRowOf } from '../../../../../sdk-core/src/bounce/contracts.ts'
import { VIEW_PROBE_CONSTANTS } from '../../../../../sdk-core/src/bounce/viewProbeLevels.ts'
import { diffuseGridAtlases, diffuseGridCacheSettings, diffuseGridShape } from './shape.ts'

test('the field’s cache is shaped by the field’s settings: its levels, the cells and growth of them, and the pool of its atlas', () => {
  const field = viewProbeSettings({
    diffuseGridNumClipmaps: 3,
    diffuseGridResolution: 32,
  }).diffuseGrid
  assert.deepEqual(diffuseGridShape(field), {
    cascadeLevels: 3,
    cascadeSize: 32,
    cascadeHalfExtentMetres: 50,
    cascadeBase: 2,
    probePool: probePoolOf(128),
  })
})

test('the field’s cache follows the view probes’ settings but for the maps’ side, their levels of detail, the probes traced an image and the marks’ reduction', () => {
  const screen = viewProbeSettings({
    diffuseGridProbeResolution: 24,
    diffuseGridNumMipmaps: 2,
    diffuseGridNumProbesToTraceBudget: 40,
  })
  const settings = diffuseGridCacheSettings(screen)
  assert.deepEqual(
    [
      settings.cache.resolution,
      settings.cache.mipmaps,
      settings.cache.budget,
      settings.cache.markDownsample,
    ],
    [24, 2, 40, 4],
    'a mark reduction of 2 on top of the interpolation’s 2',
  )
  assert.equal(
    settings.cache.filter,
    screen.cache.filter,
    'the filter is the one every cache shares',
  )
  assert.equal(settings.cache.skyVisibility, false)
})

test('the irradiance and occlusion maps of the probes are squares with a border of one, in the rows of the pool', () => {
  const field = viewProbeSettings({}).diffuseGrid
  const pool = probePoolOf(field.atlasProbes)
  const row = probeRowOf(pool)
  const { irradiance, occlusion } = diffuseGridAtlases(field, row, pool)
  assert.deepEqual(irradiance, [row * 8, (pool / row) * 8])
  assert.deepEqual(occlusion, [row * 18, (pool / row) * 18])
})

// The field's pixels read its probes' irradiance with no march of their own: its cache's rays start within their cell, where the view
// probes' cache starts them a cell's diagonal out for the view probes' own march to meet what is nearer. A cell's diagonal out, an
// emissive panel 1.2 m over the floor its probes stand on lit the floor at 2.7 where the view probes light it at 132
// (`tests/gpu/bounce/emissive-bounce.gpu.ts`, the balanced preset).
test('the field’s cache traces its rays from within their cell, as a cache no march meets nearer', () => {
  const screen = viewProbeSettings()
  assert.equal(screen.cache.minTraceScale, VIEW_PROBE_CONSTANTS.radianceProbeMinTraceScale)
  assert.equal(
    diffuseGridCacheSettings(screen).cache.minTraceScale,
    VIEW_PROBE_CONSTANTS.radianceProbeNearMinTraceScale,
  )
  assert.ok(VIEW_PROBE_CONSTANTS.radianceProbeNearMinTraceScale < 1)
})
