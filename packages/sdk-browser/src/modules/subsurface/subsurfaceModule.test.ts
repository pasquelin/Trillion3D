// The subsurface scattering is a module, on by default: a world that says nothing scatters its skin
// as it always did. Off, a surface of a subsurface model is a declaration lit as a plain one — the lit
// program given no switch of the scattering, the row wanting no image, so the code is never asked —;
// the stop gives back what the session holds of it in every view, through the retire list, a view
// let go gives back its own share, and the start makes the same again. A turn of the word is told to
// the world (`turned`, which a world binds to its open session's release and image, `slotTurned`),
// and a session opened while the module is off is told so, as a stop is.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { SUBSURFACE_MODULE } from '../../../../sdk-core/src/modules/subsurface/descriptor.ts'
import { createWorldModules, type SlotGate } from '../../session/world/worldModules.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { PassFrame } from '../../frame/slots/passSlot.ts'
import { servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { slotSwitches } from '../../frame/slots/run.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import { viewStateBytes } from '../../frame/backend/state/viewState.ts'
import { MODEL_SWITCH } from '../../materials/surface/pixelModel.ts'
import { followSubsurfaceSettings } from '../../lighting/subsurfaceProfile/viewProfiles.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { createSubsurfaceGate } from './world/engine.ts'
import { SUBSURFACE_SLOT } from './engine.ts'
import { passSlot } from './subsurfaceCode.ts'
import { loadSubsurfaceCode } from './kit.fixture.ts'

installGpuGlobals()

/** A world's modules over its subsurface scattering's life (`createSlotLife`): the turns it told the
 *  world, each with the word it took. */
function worldOf(t: TestContext) {
  const gate = createSubsurfaceGate()
  const told: boolean[] = []
  const life = createSlotLife(gate, (drawn) => void told.push(drawn))
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { subsurface: life },
  })
  t.after(() => modules.dispose())
  return { gate, modules, told }
}

/** A view's GPU share on `device` holding the model's target. */
const shareOf = (device: GPUDevice) => ({
  device,
  surfaces: { hasSubsurface: true, views: () => [], subsurfaceView: undefined },
  allocatedSize: [32, 32],
  targetSize: [32, 32],
})

/** A session's runtime on `device` under `gate`: its main view drawn and a view beside it, both
 *  holding the model's target, the settings at their defaults (the scattering on); `side`, the same
 *  runtime drawing the view beside. */
function runtimeOf(device: GPUDevice, gate: SlotGate) {
  const main = { gpu: shareOf(device) }
  const beside = { gpu: shareOf(device) }
  const rt = {
    context: { subsurfaceGate: gate },
    gpu: main.gpu,
    views: { main, active: main, persistent: [beside] },
    vis: {},
    run: { diagnostic: 'beauty', depthDrawn: false, frame: 1, gate: { temporalRevision: 0 } },
    lights: { store: { unlit: false } },
    layout: { clusters: { surfaces: { list: () => [] }, infoEpoch: 0 } },
  } as unknown as WebgpuPagesRuntime
  return { rt, side: { ...rt, gpu: beside.gpu } as unknown as WebgpuPagesRuntime }
}

/** One image of `rt` at the `beforeSky` point, as the renderer draws it: the settings read at the
 *  head of the lit image, then the passes. */
function draw(rt: WebgpuPagesRuntime) {
  followSubsurfaceSettings(rt)
  passSlot.encode!(rt, 'beforeSky', { device: rt.gpu.device } as PassFrame)
}

/** The textures the pass made on `gpu` — its views' tables, its programs' stand-ins —, and the
 *  labels of those of them not destroyed. */
function texturesOn(gpu: ReturnType<typeof fakeDevice>) {
  const made = gpu.textures.filter((texture) => texture.label?.includes('subsurface scattering'))
  const kept = () =>
    made.filter((texture) => !gpu.destroyed.includes(texture)).map((texture) => texture.label)
  return { made, kept }
}

test('the subsurface module is on by default, with no part', () => {
  const { name, enabledByDefault, requires, parts } = SUBSURFACE_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['subsurface', true, [], []])
})

test("the scattering's word turns its world's gate and tells the world; a session opened while off is told too", (t) => {
  const world = worldOf(t)
  const { enabled, by } = world.modules.page.state('subsurface')
  assert.deepEqual([enabled, by, world.gate.drawn, world.told], [true, 'default', true, []])
  world.modules.opened()
  world.modules.page.set('subsurface', false)
  world.modules.opened()
  assert.deepEqual([world.gate.drawn, world.told], [false, [false, false]])
  world.modules.page.set('subsurface', true)
  assert.deepEqual([world.gate.drawn, world.told], [true, [false, false, true]])
})

test('off, a surface of the model is lit as a plain one: no switch of the scattering, no image wants its code', () => {
  const gate = createSubsurfaceGate()
  const { rt } = runtimeOf(fakeDevice().device, gate)
  followSubsurfaceSettings(rt)
  const scatters = MODEL_SWITCH.subsurfaceScattering
  assert.equal(passSlot.switches!(rt) & scatters, scatters)
  assert.equal(SUBSURFACE_SLOT.wanted(rt), true)
  gate.drawn = false
  assert.deepEqual([passSlot.switches!(rt), SUBSURFACE_SLOT.wanted(rt)], [0, false])
})

test('the stop gives back every view’s share and the programs through the retire list; the start makes the same again', () => {
  const gpu = fakeDevice()
  const gate = createSubsurfaceGate()
  const { rt, side } = runtimeOf(gpu.device, gate)
  draw(rt)
  draw(side)
  const { made, kept } = texturesOn(gpu)
  assert.ok(made.length > 2, 'each view made its table, the session its programs’ stand-ins')
  gate.drawn = false
  assert.equal(passSlot.release!(rt), true)
  assert.equal(kept().length, made.length, 'nothing destroyed while an image may still name it')
  destroyRetired(gpu.device)
  assert.deepEqual(kept(), [], 'all given back once retired')
  assert.equal(passSlot.release!(rt), false, 'held nothing more')
  draw(rt)
  assert.equal(texturesOn(gpu).made.length, made.length, 'off: no image makes any')
  gate.drawn = true
  draw(rt)
  draw(side)
  assert.equal(texturesOn(gpu).made.length, 2 * made.length, 'back on: the same made again')
})

test('a view let go gives back its own share alone, made again by its next image', () => {
  const gpu = fakeDevice()
  const { rt, side } = runtimeOf(gpu.device, createSubsurfaceGate())
  draw(rt)
  draw(side)
  const { made, kept } = texturesOn(gpu)
  passSlot.releaseView!(side.gpu)
  destroyRetired(gpu.device)
  assert.equal(kept().length, made.length - 1, "the view beside's table alone")
  draw(side)
  assert.equal(texturesOn(gpu).made.length, made.length + 1, 'its next image makes it again')
})

test('a profile table made by an image that cannot scatter yet is counted, and given back once the scattering goes off', () => {
  const gpu = fakeDevice()
  const { rt } = runtimeOf(gpu.device, createSubsurfaceGate())
  // No depth pyramid drawn: the table is made, the passes not drawn.
  draw(rt)
  const tables = gpu.textures.filter((texture) => texture.label?.endsWith('profiles'))
  assert.equal(tables.length, 1, 'the view made its table')
  assert.ok(viewStateBytes(rt.gpu) > 0, "its bytes counted on the view's")
  ;(rt.context as unknown as Record<string, unknown>).subsurfaceScattering = false
  draw(rt)
  destroyRetired(gpu.device)
  assert.equal(gpu.destroyed.includes(tables[0]!), true, 'the settings off: the table given back')
  assert.equal(viewStateBytes(rt.gpu), 0, 'and counted no more')
})

test("the lit program's switch of the scattering is on exactly while its code is there and the module runs", async () => {
  const served = servedFamily('subsurface', loadSubsurfaceCode)
  const gate = createSubsurfaceGate()
  const { rt } = runtimeOf(fakeDevice().device, gate)
  const scatters = () => (slotSwitches(rt) & MODEL_SWITCH.subsurfaceScattering) !== 0
  try {
    assert.equal(scatters(), false, 'its code absent: lit as a plain surface')
    served.open()
    await served.demand.load()
    assert.equal(scatters(), true, 'its code there, the module running')
    gate.drawn = false
    assert.equal(scatters(), false, 'the module off')
    gate.drawn = true
    assert.equal(scatters(), true, 'on again')
  } finally {
    served.restore()
  }
})
