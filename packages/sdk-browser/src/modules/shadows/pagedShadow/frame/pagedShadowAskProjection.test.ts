// The per-light projection's pipeline is asked at a frame's entry (`askPerLightLights`), not only
// when the pass encodes: only a scene with a shadowed local light on the per-light path asks it. What the
// path needs is swapped in: the first image waits for it, a later image is drawn without it, and its
// landing draws the view again — a lamp added in motion never leaves a frame without an image. With masks
// of their own the frame projects in one pass while its lights cannot be drawn from them: the one pass it
// binds where compiled, else that one swapped in, no frame held for it, and the plain one meanwhile.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  pipelinesSettled,
} from '../../../../lighting/deferred/compileLedger.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { settledRt } from '../../../../frame/loop/hold.fixture.ts'
import { perLightPipelinesOf } from '../projection/perLightPipelines.ts'
import { localsPipeline, pipelinesFor, sunsPipeline } from '../projection/projectionPipelines.ts'
import { createPagedShadowResources } from '../../../../lighting/shadows/pagedShadow/resources.ts'
import {
  askPerLightLights,
  projectsOnePass,
  type OnePassVariant,
} from './pagedShadowAskProjection.ts'

const LIMITS = { limits: { maxStorageBuffersPerShaderStage: 10 } }
const resourcesOf = (device: GPUDevice) =>
  createPagedShadowResources(device, { coverMode: 'suns', fullMapCapacity: 7 })

/** The per-light projection once `askPerLightLights` ran for a scene of `shadowedLocals` shadowed local lights, the one-pass projection
 *  on or off, on a device whose session showed its first image or not: compiled once its compiles settled, whether a frame waited for
 *  it right after the ask, and how often its landing told the frame gate. */
async function afterAsk(
  shadowedLocals: number,
  onePass: boolean,
  shadowQuality = 1,
  shown = false,
) {
  const fake = fakeDevice(LIMITS)
  if (shown) noteFirstImage(fake.device)
  const res = resourcesOf(fake.device)
  const gate = { told: 0, resourcesChanged: () => void gate.told++ }
  const rt = {
    context: { shadowOnePassProjection: onePass, shadowQuality },
    // No lit program on this runtime: the guard and the projection's pipeline are what the test reads.
    gpu: { deferred: undefined },
    lights: { pagedShadow: { res }, store: { shadowedLocals, unlit: false } },
    run: { gate },
  } as unknown as WebgpuPagesRuntime
  const projection = perLightPipelinesOf(pipelinesFor(fake.device, res.layout)).projection
  // `ready`, not `get()`: a `get()` of a pipeline nothing asked asks it.
  assert.equal(projection.ready, false, 'not compiled before')
  askPerLightLights(rt, fake.device)
  const held = pipelinesCompiling(fake.device)
  await pipelinesSettled(fake.device)
  return { compiled: projection.ready, held, told: gate.told }
}

test('a shadowed local light on the per-light path asks the projection pipeline at the frame’s entry', async () => {
  assert.equal((await afterAsk(2, false)).compiled, true)
})

test('no shadowed local light, or the one-pass projection, asks nothing', async () => {
  assert.equal((await afterAsk(0, false)).compiled, false)
  assert.equal((await afterAsk(2, true)).compiled, false)
})

test('the shadows off, the per-light path asks nothing: one guard for the projection and the lit program', async () => {
  assert.equal((await afterAsk(2, false, 0)).compiled, false)
})

test('the projection the first image needs holds it; one asked after it holds no frame and its landing draws the view again', async () => {
  assert.deepEqual(await afterAsk(2, false), { compiled: true, held: true, told: 0 })
  assert.deepEqual(await afterAsk(2, false, 1, true), { compiled: true, held: false, told: 1 })
})

/** A settled runtime with a shadowed local light on the per-light path that reads the packed mask, lit by a lighting whose exact program for
 *  the lights' key compiles still: its compile is what `askPerLight` gives back. */
function compilingExact(device: GPUDevice) {
  const rt = settledRt()
  Object.assign(rt.context, {
    shadowQuality: 1,
    shadowOnePassProjection: true,
    clusteredDeferredShading: false,
  })
  Object.assign(rt.lights, { pagedShadow: { res: resourcesOf(device) } })
  Object.assign(rt.lights.store, { shadowedLocals: 1 })
  const compiling = new Promise<void>(() => {})
  rt.gpu.deferred = { askPerLight: () => compiling } as never
  return rt
}

test('the exact program of the lights’ key holds the first image; after it a frame is drawn with the program lent meanwhile', () => {
  const loading = fakeDevice(LIMITS).device
  askPerLightLights(compilingExact(loading), loading)
  assert.equal(pipelinesCompiling(loading), true, 'the first image waits for it')
  const shown = fakeDevice(LIMITS).device
  noteFirstImage(shown)
  askPerLightLights(compilingExact(shown), shown)
  assert.equal(
    pipelinesCompiling(shown),
    false,
    'no frame waits for it: its landing draws the view',
  )
})

test('prepare asks the lit program’s per-light pipelines before the first lit frame made the maps’ set: keyed by the scene’s lights, not by the set (#1677)', () => {
  const device = fakeDevice(LIMITS).device
  const rt = settledRt()
  Object.assign(rt.context, {
    shadowQuality: 1,
    shadowOnePassProjection: true,
    clusteredDeferredShading: false,
  })
  Object.assign(rt.lights.store, { shadowedLocals: 1 })
  assert.equal(rt.lights.pagedShadow, undefined, 'no set yet: the first lit frame makes it')
  const asked: boolean[] = []
  rt.gpu.deferred = {
    askPerLight: (_: unknown, packed: boolean) => void asked.push(packed),
  } as never
  askPerLightLights(rt, device)
  assert.deepEqual(asked, [true], 'the pipelines that read the packed mask, asked')
})

/** The one pass of the packed mask's one word, over no capsule layer, no strands, no sun: the set's own, made at the open. */
const PLAIN: OnePassVariant = { format: 'r32uint', capsule: false, hair: false, suns: false }

/** A session past its first image on the per-light path with a shadowed local light, its lighting saying whether it draws them
 *  from masks of their own (`lit.draws`), on a set whose plain one pass compiled as the open compiles it. */
async function ownMasks() {
  const device = fakeDevice(LIMITS).device
  noteFirstImage(device)
  const rt = settledRt()
  Object.assign(rt.context, { shadowQuality: 1, shadowOnePassProjection: false })
  Object.assign(rt.lights.store, { shadowedLocals: 1 })
  const lit = { draws: false }
  rt.gpu.deferred = { perLightDraws: () => lit.draws } as never
  const { layout } = resourcesOf(device)
  const p = pipelinesFor(device, layout)
  await localsPipeline(p, PLAIN.format).pipeline.prepare()
  return { device, rt, lit, layout, p }
}

test('masks of their own: the frame projects in one pass until its lights can be drawn from them — their projection swapped in, the bound program’s per-light pipelines landed', async () => {
  const { device, rt, lit, layout, p } = await ownMasks()
  Object.assign(rt.lights.store, { shadowedLocals: 0 })
  assert.equal(projectsOnePass(rt, device, layout, PLAIN), false, 'no shadowed local light')
  Object.assign(rt.lights.store, { shadowedLocals: 1 })
  const { projection } = perLightPipelinesOf(p)
  assert.equal(projectsOnePass(rt, device, layout, PLAIN), true, 'their projection compiling')
  await pipelinesSettled(device)
  assert.equal(projection.ready, true, 'swapped in by the read, no frame held')
  assert.equal(projectsOnePass(rt, device, layout, PLAIN), true, 'the lit program’s pipelines')
  lit.draws = true
  assert.equal(projectsOnePass(rt, device, layout, PLAIN), false, 'each light from its own mask')
  Object.assign(rt.context, { shadowOnePassProjection: true })
  assert.equal(projectsOnePass(rt, device, layout, PLAIN), true, 'the setting’s one pass')
})

test('masks of their own, the one pass the frame binds not compiled: it is swapped in with no frame held, the frame forced on the plain one meanwhile, its capsules and strands off; the suns’ pass read alone', async () => {
  const { device, rt, layout, p } = await ownMasks()
  const capsule = { ...PLAIN, capsule: true }
  assert.equal(projectsOnePass(rt, device, layout, capsule), true, 'forced on the plain one')
  assert.equal(capsule.capsule, false, 'its capsules’ layers off while their variant compiles')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
  await pipelinesSettled(device)
  assert.equal(localsPipeline(p, PLAIN.format, 'gbuffer', true).pipeline.ready, true, 'swapped in')
  const landed = { ...PLAIN, capsule: true }
  assert.equal(projectsOnePass(rt, device, layout, landed), true, 'landed: its own one pass')
  assert.equal(landed.capsule, true, 'with its capsules’ layers')
  const hair = { ...PLAIN, hair: true }
  assert.equal(projectsOnePass(rt, device, layout, hair), true, 'the strands’ one compiling')
  assert.equal(hair.hair, false, 'the plain one, the strands’ shadow off meanwhile')
  const suns = { ...PLAIN, suns: true }
  assert.equal(projectsOnePass(rt, device, layout, suns), false, 'the suns’ pass not compiled')
  assert.equal(sunsPipeline(p).ready, false, 'read, never asked here: the pass asks it')
})
