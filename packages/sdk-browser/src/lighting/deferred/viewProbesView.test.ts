// The view probes in the frame: their passes in order, the level off, the render scale, the budget and the order in the frame.

import test from 'node:test'
import assert from 'node:assert/strict'
import { VIEW_PROBE_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { dispatchedEntries } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { blueNoiseTextures } from '../../gpu/noise/blueNoiseTextures.ts'
import { pipelinesCompiling, pipelinesSettled } from './compileLedger.ts'
import { encodeProbeImage, probesRuntime, viewProbeWords } from './viewProbesRuntime.fixture.ts'
import { closureTilesOf } from '../../visibility/closureTiles/closureTiles.ts'
import {
  placeViewProbes,
  threeClosures,
  traceViewProbes,
} from '../../modules/bounce/kit.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

/** The words the lighting is told are 32-bit floats: the setting's default foliage strength, as one holds it. */
const FOLIAGE_STRENGTH = Math.fround(0.7)

test('one image of view probes encodes its passes in order, hands the lighting its result and counts what it cast', async () => {
  const { h, rt, encode } = await probesRuntime()
  await encode()
  assert.deepEqual(dispatchedEntries(h.dispatches), [
    // The words the last image's young history's filter set aside, laid back over the history first.
    'youngCopy',
    'placeUniform',
    'adaptiveMark',
    'adaptiveSpawn',
    'adaptiveNumber',
    'adaptiveWrite',
    'probeArgs',
    'screenData',
    // The near occlusion and the classification of the tiles, in a pass of their own before
    // the trace: they read nothing it writes.
    'occlusion',
    'tileInit',
    'tileClassify',
    'tileFinish',
    'genRays',
    'traceScreen',
    'traceScene',
    'composite',
    'spatialFilter',
    'spatialFilter',
    'spatialFilter',
    'convert',
    'fixup',
    'integrateSimple',
    'integrateSampled',
    'integrateComplete',
    'temporal',
    // The young history's filter over the tiles the temporal pass listed, and its words over the history the lighting reads.
    'youngFilter',
    'youngCopy',
  ])
  assert.deepEqual(
    h.passDescriptors.slice(-4).map((pass) => pass?.label),
    [VIEW_PROBE_PASS, VIEW_PROBE_PASS, VIEW_PROBE_PASS, VIEW_PROBE_PASS],
    'the placement, the occlusion, the trace and the pixels, each timed as the engine names it',
  )
  const metrics = rt.bounce.screen!.metrics!
  assert.deepEqual(
    [metrics.level, metrics.tile, metrics.sceneTraces, metrics.meshTraces, metrics.velocity],
    ['ultra', 16, true, false, false],
  )
  assert.equal(metrics.unavailable, null)
})

test('a view whose pixels hold several closures runs the pixel passes again for each closure past the first over the overflow tiles of the closure, over its own history, and tells the lighting they were gathered', async () => {
  const made = await probesRuntime()
  const { h, rt, encode } = made
  // Three closures, the view's overflow tiles listed ahead of the probes as after the resolve.
  await threeClosures(made)
  assert.ok(closureTilesOf(rt), 'the overflow tiles are listed')
  await encode()
  const entries = dispatchedEntries(h.dispatches)
  const classified = ['tileInit', 'tileClassify', 'tileFinish']
  const integrated = ['integrateSimple', 'integrateSampled', 'integrateComplete']
  const pixels = [...integrated, 'temporal', 'youngFilter', 'youngCopy']
  // Each closure's words set aside are laid back over its history before the placement.
  const placed = entries.indexOf('placeUniform')
  assert.deepEqual(entries.slice(placed - 3, placed), ['youngCopy', 'youngCopy', 'youngCopy'])
  // Before the trace, each closure's occlusion — the first's over the view, the others' over their
  // overflow tiles — and the first closure's classification. After it, the first closure's pixel
  // passes, then the second's and the third's, each its own, its classification first.
  const from = entries.indexOf('occlusion')
  const occluded = ['occlusion', 'occlusion', 'occlusion', ...classified, 'genRays']
  assert.deepEqual(entries.slice(from, from + 7), occluded)
  const after = entries.indexOf('integrateSimple')
  assert.equal(entries[after - 1], 'fixup', 'after the trace')
  const rest = [...pixels, ...classified, ...pixels, ...classified, ...pixels]
  assert.deepEqual(entries.slice(after), rest)
  const view = rt.gpu.viewProbes!
  assert.equal(view.closures, 3)
  assert.ok(view.indirectClosures, 'the lighting reads the history of every closure')
  assert.notEqual(view.indirectClosures, view.indirect)
  assert.equal(viewProbeWords(h)[3]! & 8, 8, 'and is told the probes gathered them (bit 3)')
})

test('the placement is a pass of its own that asks the probes of their pixels and hands the pool the probes it placed, and the trace follows in another', async () => {
  const { h, rt, encode } = await probesRuntime()
  await encode()
  const before = h.dispatches.length
  const passes = h.passDescriptors.length
  const placed = placeViewProbes(rt, h.encoder)
  assert.deepEqual(dispatchedEntries(h.dispatches.slice(before)), [
    'youngCopy',
    'placeUniform',
    'adaptiveMark',
    'adaptiveSpawn',
    'adaptiveNumber',
    'adaptiveWrite',
    'probeArgs',
    'screenData',
  ])
  assert.equal(h.passDescriptors.length, passes + 1, 'the placement alone, a pass of its own')
  const view = rt.gpu.viewProbes!
  assert.equal(
    placed?.marks?.info,
    view.resources.info[view.turn],
    'the records of the turn it placed',
  )
  traceViewProbes(rt, h.encoder, placed)
  assert.equal(h.passDescriptors.length, passes + 4, 'the occlusion, the trace and the pixels')
  const traced = dispatchedEntries(h.dispatches.slice(before))
  assert.deepEqual(traced.slice(-3), ['temporal', 'youngFilter', 'youngCopy'])
  assert.equal(
    traced.filter((entry) => entry === 'screenData').length,
    1,
    'asked once, in the placement',
  )
})

test('the view probes leave out the passes their settings leave out, and cast none at the level off', async () => {
  const lean = await probesRuntime({
    viewProbeSceneTraces: false,
    viewProbeImportanceSampling: false,
    viewProbeNearOcclusion: false,
    viewProbeSpatialFilterPasses: 1,
  })
  await lean.encode()
  assert.deepEqual(dispatchedEntries(lean.h.dispatches).slice(6), [
    'probeArgs',
    'screenData',
    // No occlusion searched: the classification of the tiles alone before the trace.
    'tileInit',
    'tileClassify',
    'tileFinish',
    'traceScreen',
    'traceScene',
    'composite',
    'spatialFilter',
    'convert',
    'fixup',
    'integrateSimple',
    'integrateSampled',
    'integrateComplete',
    'temporal',
    'youngFilter',
    'youngCopy',
  ])
  const off = await probesRuntime({ viewProbes: 'off' })
  encodeProbeImage(off.rt, off.h.encoder)
  assert.deepEqual(off.h.dispatches, [])
  assert.equal(off.rt.bounce.screen!.metrics, undefined)
  // The mode is the probes' light, none of it left.
  assert.deepEqual(
    viewProbeWords(off.h),
    [FOLIAGE_STRENGTH, 0.5, 1, 0],
    'the level off under a bounce leaves the lighting no light: black',
  )
  // With no bounce asked there is no global illumination to take the sky light's place: the lighting keeps the sky light's irradiance (mode bit 0).
  const unlit = await probesRuntime({ viewProbes: 'off' })
  unlit.rt.bounce.asked = false
  encodeProbeImage(unlit.rt, unlit.h.encoder)
  assert.deepEqual(
    viewProbeWords(unlit.h),
    [FOLIAGE_STRENGTH, 0.5, 1, 1],
    'no bounce: the sky light under their occlusion alone, never the black of a pixel the probes gather and did not read',
  )
  // The level off gives the view's probes back: the budget holds none, the lighting is left none to read.
  const held = await probesRuntime()
  await held.encode()
  assert.ok(held.rt.gpu.viewProbes!.bytes > 0, 'the probes of the view are held')
  Object.assign(held.rt.context, { viewProbes: false })
  encodeProbeImage(held.rt, held.h.encoder)
  assert.equal(held.rt.gpu.viewProbes, undefined, 'off gives them back')
})

test('a level that casts tells the lighting the probes’ light, and the level off under a bounce tells it they left none: black', async () => {
  const ultra = await probesRuntime()
  await ultra.encode()
  assert.deepEqual(
    viewProbeWords(ultra.h),
    [FOLIAGE_STRENGTH, 0.5, 1, 0],
    'mode 0: the probes’ light',
  )
  // The integration that applies the near occlusion says so in bit 2: the lighting then applies none.
  const applied = await probesRuntime({ viewProbeNearOcclusionApplyDuringIntegration: true })
  await applied.encode()
  assert.deepEqual(
    viewProbeWords(applied.h),
    [FOLIAGE_STRENGTH, 0.5, 1, 4],
    'mode 0 and bit 2: the probes’ light, the occlusion already in it',
  )
  const off = await probesRuntime({ viewProbes: 'off' })
  encodeProbeImage(off.rt, off.h.encoder)
  assert.deepEqual(off.h.dispatches, [], 'a level with no probe runs nothing')
  assert.equal(off.rt.gpu.viewProbes, undefined)
  assert.deepEqual(
    viewProbeWords(off.h),
    [FOLIAGE_STRENGTH, 0.5, 1, 0],
    'mode 0 with no probe to read: their light is none, so the pixels are black',
  )
})

test('a render scale moves the size an image is drawn at, and the probes made for the targets stay: nothing is remade, the history alone is dropped', async () => {
  const { h, rt, encode } = await probesRuntime()
  await encode()
  const made = rt.gpu.viewProbes!
  const textures = h.textures.length
  rt.gpu.targetSize = [48, 32]
  encodeProbeImage(rt, h.encoder)
  assert.equal(rt.gpu.viewProbes, made, 'the same probes, at the size the targets are made at')
  assert.equal(h.textures.length, textures, 'no texture made again')
  const metrics = rt.bounce.screen!.metrics!
  assert.deepEqual(
    [metrics.history, metrics.atlas],
    [false, [3, 3]],
    'a smaller image, its own probes in the same atlas',
  )
  assert.equal(made.image?.width, 48)
})

test('a budget with no room for the probes leaves the lighting none to read, says why, and holds none', async () => {
  const { h, rt } = await probesRuntime()
  // The engine's blue noise is made before the budget shrinks: the probes' own memory is what has no room.
  await blueNoiseTextures(h.device)
  installGpuDeviceLedger(h.device, { limit: () => 1024 })
  // The kernels compile off the frame; once they have, the first image that would make the probes finds no room for them.
  for (let waited = 0; waited < 100; waited++) {
    encodeProbeImage(rt, h.encoder)
    if (rt.bounce.screen!.metrics?.unavailable?.includes('budget')) break
    await turns(1)
  }
  assert.equal(rt.gpu.viewProbes, undefined, 'none held')
  assert.match(rt.bounce.screen!.metrics!.unavailable ?? '', /budget/)
  assert.equal(h.dispatches.length, 0, 'no pass encoded')
})

test('the probes cast nothing and give the view back where the image is not lit: its lights all removed, or a view of raw values', async () => {
  for (const [label, unlit] of [
    ['lights removed', true],
    ['a raw view', false],
  ] as const) {
    const made = await probesRuntime()
    await made.encode()
    assert.ok(made.rt.gpu.viewProbes!.bytes > 0, `${label}: held while the image is lit`)
    if (unlit) Object.assign(made.rt.lights.store, { unlit: true })
    else made.rt.run.diagnostic = 'xray'
    const before = made.h.dispatches.length
    encodeProbeImage(made.rt, made.h.encoder)
    assert.equal(made.h.dispatches.length, before, `${label}: no pass`)
    assert.equal(made.rt.gpu.viewProbes, undefined, `${label}: given back`)
  }
})

test('the kernels compile while the frames go on: the first frame waits for them, a switch of the level never makes one wait', async () => {
  const made = await probesRuntime()
  await blueNoiseTextures(made.h.device)
  encodeProbeImage(made.rt, made.h.encoder)
  assert.ok(
    pipelinesSettled(made.h.device),
    'the compile is in flight: the first frame waits for it',
  )
  assert.equal(pipelinesCompiling(made.h.device), false, 'no later frame is held for it')
})
