// The engine prepared before any world (`prepareEngine`): the engine's one device asked at once and
// every program a world of the same options draws its first image with compiled on it, through the
// device's caches; a world created once it is ready compiles none again, one created while it runs
// finds what landed and joins what is in flight. The device is kept, no world drawing, until a world
// takes it — then the rules of every world's device — or until the page hides; a second call
// prepares nothing more. On the engine's own worlds over the mock device, granted as a page's
// WebGPU grants it (`navigator.gpu`).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { light } from '../../../../sdk-core/src/world/light/light.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND, moduleCode } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { LINGER_MS } from '../../gpu/core/pipelineCache.ts'
import { canvasOf } from './engineWorld.fixture.ts'
import { fakePage } from './fakePage.fixture.ts'
import { DEVICE_REST_MS } from './sharedDevice.ts'
import { prepareEngine } from './prepareEngine.ts'
import { createWorld } from './world.ts'
import type { WorldOptions } from './options.ts'

/** The options the preparation and the world are made with: a named preset, which runs no
 *  hardware benchmark. */
const OPTIONS: WorldOptions = { quality: { preset: 'fine' } }

/** How late each compile answers, ms: some land while others are still asked. */
const ANSWER_MS = 2

/** A page on the mock device: its console quiet, every fetch answered 404, its document making the
 *  canvases of the mock device, its WebGPU granting that device (`asked.devices` the grants). */
function preparedPage(t: TestContext) {
  t.mock.method(console, 'error', () => {})
  t.mock.method(console, 'warn', () => {})
  installGpuGlobals()
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  const gpu = fakeDevice({ ...BACKEND, asyncPipelines: true })
  for (const kind of ['createRenderPipelineAsync', 'createComputePipelineAsync'] as const) {
    const compile = gpu.device[kind].bind(gpu.device) as (descriptor: never) => Promise<unknown>
    const late = (descriptor: never) =>
      new Promise((ms) => setTimeout(ms, ANSWER_MS)).then(() => compile(descriptor))
    Object.assign(gpu.device, { [kind]: late })
  }
  const page = fakePage(t)
  Object.assign(globalThis.document, { createElement: () => canvasOf(gpu.device) })
  const asked = { devices: 0 }
  const adapter = {
    features: new Set<string>(),
    limits: {},
    requestDevice: async () => (asked.devices++, gpu.device),
  }
  const webgpu = { wgslLanguageFeatures: { has: () => true }, requestAdapter: async () => adapter }
  Object.defineProperty(navigator, 'gpu', { configurable: true, value: webgpu })
  t.after(() => Reflect.deleteProperty(navigator, 'gpu'))
  return { gpu, page, asked, given: () => gpu.destroyed.includes(gpu.device) }
}

/** Every program the mock device compiled, each by what it is made of — its descriptor, its label
 *  aside, each module by its code —, in the order asked. */
const programsOf = ({ renderPipelines, computePipelines }: ReturnType<typeof fakeDevice>) =>
  [...renderPipelines, ...computePipelines].map((descriptor) =>
    JSON.stringify(descriptor, (field: string, value: unknown) =>
      field === 'label' ? undefined : field === 'module' ? moduleCode(value as never) : value,
    ),
  )

/** Settles once no compile is in flight on `device`. */
async function compiled(device: GPUDevice) {
  for (let left = pipelinesSettled(device); left; left = pipelinesSettled(device)) await left
}

/** A world of `OPTIONS` on the engine's device, its page leading it, holding a box of the default
 *  material under a sun that casts shadows; disposed after `t` at the latest — before its page
 *  hides, by the test, so that the next test's page finds no device resting. */
function boxWorld(t: TestContext, gpu: ReturnType<typeof fakeDevice>) {
  const world = createWorld(canvasOf(gpu.device), { ...OPTIONS, interactive: false })
  t.after(() => world.dispose())
  world.scene.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
  world.scene.add(light.directional({ intensity: 3, position: [4, 5, 2], castShadow: true }))
  return world
}

for (const [when, waitMs] of [
  ['once the engine is prepared', 0],
  ['past the time a pipeline let go lingers', LINGER_MS + 100],
] as const)
  test(`the prepared engine holds its device and programs alone; a world created ${when} compiles none again`, async (t) => {
    const { gpu, page } = preparedPage(t)
    await prepareEngine(OPTIONS).ready
    const gone = new Set<object>(gpu.destroyed)
    // The canvas's own textures aside, which its page holds: every one the engine made has a label.
    const held = [...gpu.buffers, ...gpu.textures].filter((made) => made.label && !gone.has(made))
    assert.deepEqual(held, [], 'nothing held but the device and its programs')
    await new Promise((waited) => setTimeout(waited, waitMs))
    const prepared = programsOf(gpu)
    assert.ok(prepared.length > 20, `the preparation compiled the programs: ${prepared.length}`)
    const world = boxWorld(t, gpu)
    await world.awaitPages()
    await compiled(gpu.device)
    assert.deepEqual(programsOf(gpu).slice(prepared.length), [], 'every program found made')
    world.dispose()
    page.show('hidden')
  })

test('the prepared device is kept, no world drawing, until a world takes it; then a world’s rules', async (t) => {
  const { gpu, page, asked, given } = preparedPage(t)
  await prepareEngine(OPTIONS).ready
  assert.equal(asked.devices, 1, 'the device asked before any world')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.timers.tick(DEVICE_REST_MS * 6)
  assert.ok(!given(), 'kept past the rest of a device no world draws on')
  t.mock.timers.reset()
  const world = boxWorld(t, gpu)
  await world.awaitPages()
  assert.equal(asked.devices, 1, 'the world draws on the device prepared')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  world.dispose()
  assert.ok(!given(), 'resting after the last world')
  t.mock.timers.tick(DEVICE_REST_MS)
  assert.ok(given(), 'given back once its rest ran out, as any world’s device')
  t.mock.timers.reset()
  page.show('hidden')
})

test('the prepared device is given back as the page hides; prepared again once shown', async (t) => {
  const { page, asked, given } = preparedPage(t)
  await prepareEngine(OPTIONS).ready
  page.show('hidden')
  assert.ok(given(), 'given back as the page hides')
  const hidden = prepareEngine(OPTIONS)
  await new Promise((turn) => setTimeout(turn, 5))
  assert.equal(asked.devices, 1, 'none asked while the page is hidden')
  page.show('visible')
  await hidden.ready
  assert.equal(asked.devices, 2, 'asked once the page is shown')
  page.show('hidden')
})

test('prepared twice, the engine prepares once', async (t) => {
  const { gpu, page, asked } = preparedPage(t)
  const first = prepareEngine(OPTIONS)
  assert.equal(prepareEngine(OPTIONS), first, 'the preparation under way')
  await first.ready
  const prepared = programsOf(gpu).length
  assert.equal(prepareEngine(OPTIONS), first, 'the preparation done')
  await prepareEngine().ready
  assert.equal(programsOf(gpu).length, prepared, 'no program compiled again')
  assert.equal(asked.devices, 1, 'one device asked')
  page.show('hidden')
})

test('a world created while the engine prepares finds what landed and joins what is in flight', async (t) => {
  const { gpu, page } = preparedPage(t)
  const preparation = prepareEngine(OPTIONS)
  for (let turn = 0; programsOf(gpu).length < 20 && turn < 10_000; turn++)
    await new Promise((next) => setTimeout(next, 1))
  const asked = programsOf(gpu).length
  assert.ok(asked >= 20, 'the preparation is under way')
  const world = boxWorld(t, gpu)
  await world.awaitPages()
  await preparation.ready
  await compiled(gpu.device)
  const programs = programsOf(gpu)
  const twice = programs.filter((program, at) => programs.indexOf(program) !== at)
  assert.ok(programs.length > asked, 'compiles asked after the world was created')
  assert.deepEqual(twice, [], 'no program compiled twice')
  world.dispose()
  page.show('hidden')
})
