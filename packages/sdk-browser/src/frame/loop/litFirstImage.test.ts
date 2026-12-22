// #1362: the first image arrives lit. The lit program compiles during prepare, before any frame; a
// scene with no transparent object compiles no blend program; the unlit view keeps what a surface
// emits.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createDeferredLighting } from '../../lighting/deferred/deferred.ts'
import { FULL_CONTRACT } from '../../lighting/deferred/contractCuts.ts'
import { createWebgpuBlendPipelines } from '../../blend/pipelines.ts'
import { litPrograms } from '../prepare/contractLight.ts'
import { validated } from '../../gpu/core/errorScope.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { settledRt } from './hold.fixture.ts'
import { surface, view } from './deferredHarness.fixture.ts'
import { BLEND_SHADER, UNLIT_LIGHTING_SHADER } from '../../gpu/core/shaderTexts.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

test('the lit program starts compiling with prepare, before the first frame asks for it', async () => {
  const { device, renderPipelines } = fakeDevice()
  // Every render pipeline the device was asked for, by its module.
  const compiled = () => renderPipelines.map((made) => made.fragment?.module.label ?? '')
  const lighting = await createDeferredLighting(device, undefined, {
    precompile: true,
    key: { ...FULL_CONTRACT, narrow: true },
  })
  // No frame has asked anything: prepare alone started and awaits them.
  await lighting.litReady
  assert.ok(
    compiled().some((label) => /^DIRECT_NARROW/.test(label)),
    'the narrow program',
  )
  assert.ok(
    compiled().some((label) => /^DIRECT_(?!NARROW)/.test(label)),
    'and its wide twin',
  )
  assert.ok(!compiled().some((label) => label.startsWith('BOUNCE')), 'no bounce unless wanted')
  const direct = { lights: {} as GPUBuffer }
  assert.equal(lighting.awaited(direct), undefined, 'the first frame waits for nothing')
  lighting.bind(surface, view(), view(), true, direct)
  assert.equal(lighting.usesContract, true, 'the first frame is lit')
})

test('the per-light path waits for the program the image will bind, never for the one lent while it compiles', async () => {
  const { device } = fakeDevice()
  const lighting = await createDeferredLighting(device, undefined, {
    precompile: true,
    key: { ...FULL_CONTRACT, narrow: true },
  })
  await lighting.litReady
  const lights = {} as GPUBuffer
  const later = { lights, narrow: true, rectless: true, localless: true, lobeless: true }
  assert.equal(lighting.awaited(later), undefined, 'a ready program would light the image')
  const compiling = lighting.askPerLight(later, false)
  assert.ok(compiling, 'the per-light path still waits for the exact program to compile')
  await compiling
  assert.equal(lighting.askPerLight(later, false), undefined, 'compiled: its pipelines are asked')
})

test('the per-light path asks the pipelines of the one program the frame binds, once, beside its compile, and none of the stand-in lent while it compiles', async () => {
  const { device, renderPipelines } = fakeDevice()
  const perLight = () =>
    renderPipelines
      .map((made) => made.fragment?.module.label ?? '')
      .filter((label) => /_LOCAL_UNBATCHED/.test(label))
  const lighting = await createDeferredLighting(device, undefined, {
    precompile: true,
    key: { ...FULL_CONTRACT, narrow: true },
  })
  await lighting.litReady
  const later = {
    lights: {} as GPUBuffer,
    narrow: true,
    rectless: true,
    localless: true,
    lobeless: true,
  }
  const compiling = lighting.askPerLight(later, false)
  assert.ok(compiling, 'the exact program compiles, the frame waits for it')
  await Promise.resolve()
  // The exact program's per-light passes are made before its other passes compile, and asked beside them (#1677).
  const exact = 'DIRECT_NARROW_RECTLESS_LOCALLESS_LOBELESS_LOCAL_UNBATCHED_'
  assert.ok(perLight().length > 0, 'the exact program’s per-light pipelines compile beside it')
  assert.ok(
    perLight().every((label) => label.startsWith(exact)),
    'the lent stand-in’s per-light pipelines are not compiled meanwhile',
  )
  await compiling
  assert.equal(lighting.askPerLight(later, false), undefined)
  await Promise.resolve()
  const once = perLight().length
  assert.ok(
    perLight().every((label) => label.startsWith(exact)),
    'the exact program’s per-light pipelines alone',
  )
  assert.equal(lighting.askPerLight(later, false), undefined)
  assert.equal(perLight().length, once, 'asked once, however often the frames ask')
})

test('an unshadowed program that fails holds the frame on its shadowed twin, never unlit', async () => {
  const { device } = fakeDevice()
  let release!: () => void
  const gate = new Promise<void>((done) => (release = done))
  const compile = device.createRenderPipelineAsync.bind(device)
  device.createRenderPipelineAsync = async (descriptor) => {
    const label = descriptor.fragment?.module.label ?? ''
    if (label.includes('_UNSHADOWED')) throw new Error('refused')
    if (label.startsWith('DIRECT')) await gate
    return compile(descriptor)
  }
  let redrawn = 0
  const lighting = await createDeferredLighting(device, () => redrawn++)
  const direct = { lights: {} as GPUBuffer, unshadowed: true, rectless: true }
  const asked = lighting.awaited(direct)
  assert.ok(asked, 'the frame waits for its program')
  await asked.catch(() => undefined)
  await turns(1)
  const twin = lighting.awaited(direct)
  assert.ok(twin, 'the failed program hands the frame to its twin')
  // The held frame's trace names the program it waits for: the twin, never the failed one.
  const label = lighting.awaitedLabel()
  assert.match(label ?? '', /^DIRECT/)
  assert.doesNotMatch(label ?? '', /_UNSHADOWED/, 'the twin named, not the program that failed')
  release()
  await twin
  assert.equal(redrawn, 1, 'the twin landing redraws the frame')
  assert.equal(lighting.awaited(direct), undefined)
  lighting.bind(surface, view(), view(), true, direct, () => {})
  assert.equal(lighting.usesContract, true, 'the frame is lit')
})

test('prepare precompiles the lit program only for a lit view, never the bounce’s, and says a failure either way', () => {
  const rt = Object.assign(settledRt(), { diag: { diagnosticFailure: () => {} } })
  Object.assign(rt.bounce, { wanted: true })
  assert.equal(litPrograms(rt).precompile, true)
  // The bounce's are no first image's: started once its programs landed (`startBounceLitPrograms`, #1677).
  assert.equal('bounce' in litPrograms(rt), false, 'no bounce program precompiled')
  Object.assign(rt.lights, { store: { count: 0, unlit: true, simple: { capacity: 0 } } })
  assert.equal(litPrograms(rt).precompile, false, 'an unlit view compiles it only when asked')
  assert.equal(typeof litPrograms(rt).onFailure, 'function')
})

test('a scene with no transparent object compiles no blend program', async () => {
  const blend = fakeDevice()
  await createWebgpuBlendPipelines(blend.device, [])
  assert.deepEqual(blend.renderPipelines, [], 'no forward material pipeline')
})

test('a pipeline the device refuses off the thread is a refusal, not a throw', async () => {
  const { device } = fakeDevice()
  const refused = await validated(device, async () => {
    throw new GPUPipelineError('refused', { reason: 'internal' })
  })
  assert.equal(refused, undefined)
  await assert.rejects(validated(device, async () => Promise.reject(new Error('other'))))
})

test('the unlit view keeps what a surface emits, opaque and transparent alike', () => {
  assert.match(
    UNLIT_LIGHTING_SHADER,
    /colours,coord,0,0\)\.rgb\+surfaceEmissiveAo\(coord,flag\)\.rgb/,
  )
  // The layer's light, its emission added, is laid pre-exposed through the display layers' route.
  assert.match(
    BLEND_SHADER,
    /\}else\{rgb\+=s\.emissive;\}[^]*?return blendShownOut\(in,s,vec4f\(preExposedClipped\(rgb\),alpha\),unlit,masked\);/,
  )
  assert.match(
    BLEND_SHADER,
    /fn blendShownOut\([^]*?let hdr=select\(shown\.rgb,vec3f\(0\.0\),holdoutPrimitive\(in\)\);\s*let r=displayRoute\(hdr,/,
  )
})
