// The baked light is a module, on by default: a world that says nothing reads its baked scenes'
// baked light volume as it always did. Off, the lightmap is neither read from the cache nor made —
// every reader of it answers black, the image a scene baked with none draws —; the stop gives back
// the lightmap read (the reader forgotten) and its resources (retired, destroyed at once outside a
// frame), and the start reads and makes it again. The lightmap draws no pass of its own beside the
// lighting's, so the module's life has the session follow its word (`Engine.followModule('bakedLight')`); a
// session opened while it is off reads nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BAKED_LIGHT_MODULE } from '../../../../sdk-core/src/modules/bakedLight/descriptor.ts'
import { MODULE_SETTING_FAMILIES } from '../../../../sdk-core/src/modules/settingFamilies.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import { settleImages, turn } from '../../frame/slots/passSlot.fixture.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { pipelinesCompiling, swapsSettled } from '../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { unmetered } from '../../geometry/cluster/byteMeter.ts'
import { lightmapAtOpen, bakedLightVolumeReader } from './fileLoad.ts'
import { bakedLightVolumeOf } from './frame.ts'
import { createBakedLightGate } from './world/engine.ts'
import {
  LIGHTMAP,
  bakedWorld,
  lightmapFile,
  lightmapHeld,
  lightmapRead,
} from './bakedLightWorld.fixture.ts'

test('the baked light module is on by default, with no part; the lightmap settings are its own', () => {
  const { name, enabledByDefault, requires, parts } = BAKED_LIGHT_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['bakedLight', true, [], []])
  assert.equal(MODULE_SETTING_FAMILIES.bakedLightVolume, 'bakedLight')
})

test("the baked light's word turns its world's gate and tells the world; a session opened while off is told too", (t) => {
  const gate = createBakedLightGate()
  const told: boolean[] = []
  const life = createSlotLife(gate, (drawn) => void told.push(drawn))
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { bakedLight: life },
  })
  t.after(() => modules.dispose())
  const { enabled, by } = modules.page.state('bakedLight')
  assert.deepEqual([enabled, by, gate.drawn, told], [true, 'default', true, []])
  modules.opened()
  modules.page.set('bakedLight', false)
  modules.opened()
  assert.deepEqual([gate.drawn, told], [false, [false, false]])
  modules.page.set('bakedLight', true)
  assert.deepEqual([gate.drawn, told], [true, [false, false, true]])
})

test('a session opens with the lightmap read while the module runs, and reads none while it is off', async () => {
  const gate = createBakedLightGate()
  const { read, counts } = lightmapFile()
  assert.equal((await lightmapAtOpen({ bakedLightGate: gate }, read))?.data, LIGHTMAP)
  assert.equal((await lightmapAtOpen({}, read))?.data, LIGHTMAP, 'a session no world opened')
  gate.drawn = false
  assert.equal(await lightmapAtOpen({ bakedLightGate: gate }, read), undefined)
  assert.equal(counts.reads, 2, 'nothing read while off')
  assert.equal(lightmapAtOpen({ bakedLightGate: gate }, undefined), undefined, 'no lightmap baked')
  const none = bakedLightVolumeReader(
    {} as never,
    'https://c/',
    undefined,
    unmetered,
    undefined as never,
  )
  assert.equal(none, undefined, 'a cache whose job baked none has no reader')
})

test('on: the lightmap made; off: the read and every resource given back, none read nor made; on again: read and made again', async (t) => {
  const world = bakedWorld(t)
  const session = await world.open()
  await settleImages(session)
  assert.equal(world.counts.reads, 1, 'read beside the manifest')
  assert.ok(lightmapHeld(session) >= 10, 'its nine textures and view block made')
  assert.ok(lightmapRead(session)?.gpu, 'the lit image reads it')
  world.modules.page.set('bakedLight', false)
  assert.deepEqual(world.followed, [true], 'followed once, holding it')
  assert.equal(lightmapHeld(session), 0, 'every resource given back')
  assert.equal(lightmapRead(session), undefined)
  assert.equal(session.rt.context.bakedLightVolumeData, undefined, 'the lightmap read let go')
  assert.equal(world.counts.forgets, 1, 'its reader forgotten')
  await settleImages(session)
  assert.deepEqual([world.counts.reads, lightmapHeld(session)], [1, 0], 'off: none read nor made')
  world.modules.page.set('bakedLight', true)
  await settleImages(session)
  assert.deepEqual(world.followed, [true, true], 'the start followed, its views drawn again')
  assert.equal(world.counts.reads, 2, 'back on: read again')
  assert.ok(lightmapHeld(session) >= 10, 'back on: made again')
  assert.ok(lightmapRead(session)?.gpu, 'back on: read by the lit image')
})

test('a session opened after the stop honours it from its first image: nothing read, nothing made', async (t) => {
  const world = bakedWorld(t)
  world.modules.page.set('bakedLight', false)
  const session = await world.open()
  assert.deepEqual(world.followed, [false], 'told as it opened, holding nothing')
  await settleImages(session)
  assert.deepEqual([world.counts.reads, lightmapHeld(session)], [0, 0])
  assert.equal(bakedLightVolumeOf(session.rt, session.gpu.device), undefined)
})

test('the setting off with the module on makes none, and asks no read after a stop', async (t) => {
  const world = bakedWorld(t, { bakedLightVolume: false })
  const session = await world.open()
  await settleImages(session)
  assert.equal(world.counts.reads, 1, 'the opening read alone, as before the module')
  assert.equal(lightmapHeld(session), 0, 'nothing made')
  world.modules.page.set('bakedLight', false)
  assert.deepEqual(world.followed, [false], 'the read let go, nothing made: no image asked')
  assert.equal(session.rt.context.bakedLightVolumeData, undefined, 'the read let go all the same')
  world.modules.page.set('bakedLight', true)
  await settleImages(session)
  assert.deepEqual([world.counts.reads, lightmapHeld(session)], [1, 0], 'nothing read nor made')
})

test('on after the first image: its programs swapped in, no frame held, the lightmap read once they landed, told once', async (t) => {
  const world = bakedWorld(t)
  world.modules.page.set('bakedLight', false)
  const session = await world.open()
  await settleImages(session)
  const { rt } = session
  const device = rt.gpu.device!
  const told = t.mock.method(rt.run.gate, 'resourcesChanged')
  const landings = () =>
    told.mock.calls.filter(({ arguments: [cause] }) => cause === CAUSE.bakedLightVolume).length
  world.modules.page.set('bakedLight', true)
  session.backend.render(cameraAt(0, 5))
  await turn()
  assert.equal(landings(), 1, 'the file read, told')
  session.backend.render(cameraAt(0.02, 5))
  assert.ok(rt.bakedLightVolume?.gpu, 'its textures made')
  assert.equal(pipelinesCompiling(device), false, 'no frame held on its programs')
  assert.equal(bakedLightVolumeOf(rt, device), undefined, 'read by no image meanwhile')
  await swapsSettled(device)
  assert.equal(landings(), 2, 'the set landed, told once')
  session.backend.render(cameraAt(0.04, 5))
  assert.equal(bakedLightVolumeOf(rt, device), rt.bakedLightVolume?.gpu, 'read once landed')
  await session.backend.flush()
  assert.equal(landings(), 2, 'nothing more told')
})
