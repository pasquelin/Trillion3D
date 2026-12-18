// The diffuse grid's near occlusion: the pass the view probes run, over the tile the field's radius names and alone.

import test from 'node:test'
import assert from 'node:assert/strict'
import { viewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.fixture.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  ensureFieldOcclusion,
  fieldOcclusionGeometry,
  fieldOcclusionSettings,
  fieldSearchesOcclusion,
  reservoirOcclusionSettings,
  reservoirSearchesOcclusion,
} from './occlusionOnly.ts'
import { geometryOfTile } from '../../../lighting/bounce/screen/viewProbeLayout.ts'

test('the field searches the occlusion over a tile of its radius in pixels, held to 4 and 64, with the amount alone', () => {
  const field = (radius: number, extra: object = {}) =>
    fieldOcclusionSettings(viewProbeSettings({ diffuseGridNearOcclusionRadius: radius, ...extra }))
  assert.equal(field(32).downsampleFactor, 32, 'the default radius of 32 pixels: a reach of 64')
  assert.equal(field(1).downsampleFactor, 4)
  assert.equal(field(500).downsampleFactor, 64)
  assert.equal(field(32).nearBounce, false)
  const ultra = viewProbeSettings({ viewProbes: 'ultra' })
  assert.equal(
    fieldOcclusionSettings(ultra).bentNormal,
    ultra.bentNormal,
    'the bent normal follows the view’s',
  )
  const settings = viewProbeSettings()
  assert.equal(
    fieldOcclusionSettings(settings),
    fieldOcclusionSettings(settings),
    'made once for a settings object',
  )
})

test('the field searches no occlusion where the switch is off, the intensity zero or the radius under a pixel', () => {
  assert.equal(fieldSearchesOcclusion(viewProbeSettings()), true)
  assert.equal(fieldSearchesOcclusion(viewProbeSettings({ viewProbeNearOcclusion: false })), false)
  assert.equal(fieldSearchesOcclusion(viewProbeSettings({ viewProbeOcclusionIntensity: 0 })), false)
  assert.equal(
    fieldSearchesOcclusion(viewProbeSettings({ diffuseGridNearOcclusionRadius: 0 })),
    false,
  )
})

test('the resampled gather searches the occlusion over a tile of half its reach in pixels, held to 4 and 64, once for a settings object and a tile', () => {
  const settings = (extra: object = {}) => viewProbeSettings(extra)
  assert.equal(reservoirOcclusionSettings(settings(), 1920).downsampleFactor, 19)
  assert.equal(
    reservoirOcclusionSettings(
      settings({ resampledGatherNearOcclusionMaxScreenTraceFraction: 0.5 }),
      1920,
    ).downsampleFactor,
    64,
  )
  assert.equal(reservoirOcclusionSettings(settings(), 100).downsampleFactor, 4)
  assert.equal(reservoirOcclusionSettings(settings(), 100).nearBounce, false)
  const base = settings()
  assert.equal(reservoirOcclusionSettings(base, 1920), reservoirOcclusionSettings(base, 1920))
  assert.notEqual(reservoirOcclusionSettings(base, 1920), reservoirOcclusionSettings(base, 1280))
})

test('the resampled gather searches no occlusion where its switch or the probes’ is off, the strength is zero or the reach under a pixel', () => {
  assert.equal(reservoirSearchesOcclusion(viewProbeSettings(), 1920), true)
  for (const off of [
    { resampledGatherNearOcclusion: false },
    { viewProbeNearOcclusion: false },
    { viewProbeOcclusionIntensity: 0 },
    { resampledGatherNearOcclusionMaxScreenTraceFraction: 0 },
  ])
    assert.equal(
      reservoirSearchesOcclusion(viewProbeSettings(off), 1920),
      false,
      String(Object.keys(off)),
    )
})

// Caught: an answer made at each image (`encodeTileOcclusion` returned a new record), and the
// resources' key built as a string at each image: the run and its answer are those held while the
// size and the settings they read stand.
test('the occlusion alone keeps its resources and its answer while the size and its settings stand', () => {
  const { device } = fakeDevice()
  const settings = fieldOcclusionSettings(viewProbeSettings({}))
  const run = ensureFieldOcclusion(undefined, device, [64, 32], settings)
  assert.equal(ensureFieldOcclusion(run, device, [64, 32], settings), run, 'held')
  assert.deepEqual(
    [run.answer.view, run.answer.reduction, run.answer.bent],
    [run.view, settings.occlusionDownsample, settings.bentNormal],
  )
  assert.notEqual(ensureFieldOcclusion(run, device, [64, 33], settings), run, 'another size')
})

// Caught: the geometry of an image held while only its size stood (`geometryAt`), the run kept where the adaptive probes' share
// of the rows or the tracing side moved at the same size — the occlusion pass then read the rows and sides of the old settings.
test('the occlusion alone takes the geometry of its settings where they moved at the same size and tile', () => {
  const { device } = fakeDevice()
  const size = [640, 320] as const
  const before = fieldOcclusionSettings(viewProbeSettings({ viewProbeAdaptiveFraction: 0.25 }))
  const run = ensureFieldOcclusion(undefined, device, size, before)
  let held = fieldOcclusionGeometry(run, size, before)
  for (const moved of [{ viewProbeAdaptiveFraction: 0.5 }, { viewProbeTracingResolution: 4 }]) {
    const settings = fieldOcclusionSettings(viewProbeSettings(moved))
    const wanted = geometryOfTile(size[0], size[1], settings.downsampleFactor, settings)
    assert.notDeepEqual(wanted, held, `${Object.keys(moved)} moves the geometry`)
    assert.equal(ensureFieldOcclusion(run, device, size, settings), run, 'the run kept')
    held = fieldOcclusionGeometry(run, size, settings)
    assert.deepEqual(held, wanted, String(Object.keys(moved)))
  }
})
