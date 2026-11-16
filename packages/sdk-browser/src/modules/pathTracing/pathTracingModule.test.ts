// The path tracer is a module, off by default: a world that says nothing draws as it always did and
// never asks the tracer's code. The `pathTracing` setting the page writes is the page's word on it,
// one switch: a session a world opens reads the module's word alone (`SlotGate`). On, the
// code is asked and the views are path traced; off again, every view's accumulation, targets and
// tables and the tracer's own trace are given back after the image that may name them, and the
// pipelines its session's device made of it are let go.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { PATH_TRACING_MODULE } from '../../../../sdk-core/src/modules/pathTracing/descriptor.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { standInWorld } from '../../session/world/standInSession.fixture.ts'
import { running } from '../../session/world/restyle.fixture.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { denoisePipelinesOf } from './denoisePipelines.ts'
import { shadePipelinesFor } from './shadeHitPipelines.ts'
import { pathTracingMaker } from './pipelines.ts'
import { passSlot } from './pathTracingCode.ts'
import { noteTraceRefusal } from './ownRays.ts'
import { stateOn } from './frameState.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import { floorWorld } from './floorWorld.fixture.ts'
import { loadPathTracingCode } from './kit.fixture.ts'
import { createPathTracingGate } from './world/worldPathTracing.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'

/** The floor world (`floorWorld`), its session handed the gate of a world's path tracing module,
 *  the module's word written through `page`, whose life gives back through the open session what
 *  the tracer holds at each stop, as a world's does (`Engine.releasePassSlot`). The surface atlas
 *  makes no imprint: every scene trace made is the tracer's own; `held` lists the buffers the tracer
 *  and that trace made so far. */
async function tracedWorld(t: TestContext) {
  const gate = createPathTracingGate()
  const floor = floorWorld(t, { pathTracingGate: gate })
  const { world } = floor
  const life = createSlotLife(gate, (on) => {
    if (!on) world.runtime.explorer?.engine.releasePassSlot('pathTracing')
  })
  const modules = createWorldModules({
    canvas: {} as never,
    changed() {},
    lives: { pathTracing: life },
  })
  t.after(() => modules.dispose())
  await running(world, () => true)
  world.runtime.explorer!.setSurfaceAtlas('runtimeMeshImprints', false)
  await running(world, () => true)
  const held = () =>
    world.gpu.buffers.filter(
      ({ label }) =>
        label?.startsWith('Trillion3D path tracer') || label?.startsWith('Trillion3D scene trace'),
    )
  return { ...floor, gate, page: modules.page, held }
}

test('the path tracing module is off by default, with no part', () => {
  assert.deepEqual(
    [PATH_TRACING_MODULE.name, PATH_TRACING_MODULE.enabledByDefault],
    ['pathTracing', false],
  )
  assert.deepEqual([PATH_TRACING_MODULE.requires, PATH_TRACING_MODULE.parts], [[], []])
})

test("the pathTracing setting a page writes is the page's word on the module, taken back with it", (t) => {
  const { world } = standInWorld(t, { options: { pathTracing: true } })
  t.after(() => world.dispose())
  const state = () => world.modules.state('pathTracing')
  assert.deepEqual([state().enabled, state().by], [true, 'page'], 'the world opened on it')
  world.pathTracing = { pathTracing: null }
  assert.deepEqual([state().enabled, state().by], [false, 'default'])
  world.pathTracing = { pathTracing: true }
  assert.deepEqual([state().enabled, state().by], [true, 'page'])
  // A stronger word wins over the page's, the setting kept as written.
  world.modules.editor.set('pathTracing', false)
  assert.deepEqual([state().enabled, state().by], [false, 'editor'])
  assert.equal(world.pathTracing.pathTracing, true)
  world.modules.editor.clear('pathTracing')
  assert.equal(state().enabled, true)
})

// A slot module's stop draws the views again, held or not (the slot modules' rule,
// `../../session/world/slotStarted.test.ts`): a still image's predicates read the row's word.
test("a world's start asks its open session an image; its stop has the session give back all the tracer holds and asks an image, held or not", (t) => {
  const { world, told } = standInWorld(t)
  t.after(() => world.dispose())
  world.modules.set('pathTracing', true)
  assert.deepEqual([told.said, told.frames], [[], 1], 'started: an image asked')
  world.modules.set('pathTracing', false)
  assert.deepEqual([told.said, told.frames], [['pathTracing'], 2], 'stopped: given back')
  told.held = false
  world.modules.set('pathTracing', true)
  world.modules.set('pathTracing', false)
  assert.deepEqual(told.said, ['pathTracing', 'pathTracing'])
  assert.equal(told.frames, 4, 'none held: an image asked for the stop all the same')
})

test('a session opened while the path tracing is off, holding nothing, is asked no image', (t) => {
  const { world, told, opened } = standInWorld(t, { open: false })
  t.after(() => world.dispose())
  told.held = false
  opened()
  assert.ok(told.marks.includes('pathTracing false'), 'told as it opened, with no mark')
  assert.equal(told.frames, 0, 'holding nothing: no image')
})

test('a world that says nothing of the path tracing never asks its code, whatever its session holds', async (t) => {
  const served = servedFamily('pathTracing', loadPathTracingCode)
  served.open()
  try {
    const { world, gate, lead } = await tracedWorld(t)
    // The session's own setting is no switch beside the module's word.
    world.runtime.explorer!.setPathTracing('pathTracing', true)
    await lead(4)
    assert.equal(gate.drawn, false)
    assert.equal(served.asked(), 0, 'its family never asked')
  } finally {
    served.restore()
  }
})

test('on, the code is asked and the views path traced; off, all the tracer held is given back', async (t) => {
  const served = servedFamily('pathTracing', loadPathTracingCode)
  served.open()
  try {
    const { world, gate, page, traced, held, lead } = await tracedWorld(t)
    page.set('pathTracing', true)
    assert.equal(gate.drawn, true)
    await running(world, () => traced())
    assert.ok(served.asked() > 0, 'its family asked')
    const made = held()
    assert.ok(made.length > 0)
    page.set('pathTracing', false)
    assert.equal(gate.drawn, false)
    // Given back at the stop itself, before any image: a page that draws no more keeps none of it.
    assert.deepEqual(
      made.filter((buffer) => !world.gpu.destroyed.includes(buffer)).map(({ label }) => label),
      [],
      'nothing held',
    )
    const from = world.gpu.computePasses.length
    await lead(2)
    assert.equal(traced(from), false, 'no view path traced')
    // Back on, it traces again from nothing, as at its first start.
    page.set('pathTracing', true)
    const again = world.gpu.computePasses.length
    await running(world, () => traced(again))
    assert.deepEqual(world.said.failed, [])
  } finally {
    served.restore()
  }
})

test("a session closed while it traces gives back the tracer's own scene trace", async (t) => {
  const served = servedFamily('pathTracing', loadPathTracingCode)
  served.open()
  try {
    const { world, traced } = floorWorld(t, { pathTracing: true })
    await running(world, () => traced())
    const traces = world.gpu.buffers.filter(({ label }) =>
      label?.startsWith('Trillion3D scene trace'),
    )
    assert.ok(traces.length > 0)
    await world.runtime.explorer!.dispose()
    assert.deepEqual(
      traces.filter((buffer) => !world.gpu.destroyed.includes(buffer)).map(({ label }) => label),
      [],
      'every scene trace of the session destroyed',
    )
  } finally {
    served.restore()
  }
})

/** A session's runtime as the tracer's code reads it, on the kit's device, its main view the one
 *  drawn and none beside it. */
function bareRuntime() {
  installGpuGlobals()
  const { device } = fakeDevice(BACKEND)
  const main = { gpu: {} }
  const rt = {
    context: {},
    gpu: { device },
    views: { main, active: main, persistent: [] },
  } as unknown as WebgpuPagesRuntime
  return { device, rt }
}

test("a stop where the session held the tracer's own trace alone answers it held some", () => {
  const { rt } = bareRuntime()
  // The own trace's record and its mask hold, made as a first image asks them, no view's run yet.
  noteTraceRefusal(rt, undefined)
  assert.equal(passSlot.release!(rt), true, 'its own trace given back')
  assert.equal(passSlot.release!(rt), false, 'once')
})

test('a view parked or let go gives back its tracer, made anew by its next image', () => {
  const { device, rt } = bareRuntime()
  const state = stateOn(rt, device)
  let destroyed = 0
  // The view's accumulation, targets and tables: a stand-in that counts its destroys, holding no
  // table made again in place.
  state.gpu = {
    device,
    inPlaceBytes: () => 0,
    destroy: () => void destroyed++,
  } as unknown as typeof state.gpu
  passSlot.releaseView!(rt.gpu)
  assert.equal(destroyed, 0, 'retired with the image that may still name it')
  destroyRetired(device)
  assert.equal(destroyed, 1, 'destroyed once no image may name it')
  assert.notEqual(stateOn(rt, device), state)
})

test("the module's stop lets go of the pipelines the session's device made of the tracer", () => {
  const { device, rt } = bareRuntime()
  const denoiser = denoisePipelinesOf(device)
  const shade = shadePipelinesFor(device, false, false)
  const makers = [pathTracingMaker(device, 'plain'), pathTracingMaker(device, 'cloudsClosures')]
  assert.equal(passSlot.release!(rt), false, 'no view held a run')
  assert.equal(denoisePipelinesOf.known(device), undefined)
  assert.notEqual(denoisePipelinesOf(device), denoiser, "the denoiser's made again")
  assert.notEqual(shadePipelinesFor(device, false, false), shade, "the shade's made again")
  assert.notEqual(pathTracingMaker(device, 'plain'), makers[0], "the trace's makers made again")
  assert.notEqual(pathTracingMaker(device, 'cloudsClosures'), makers[1])
})
