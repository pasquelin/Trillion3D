// The baked light is a module, on by default: a world that says nothing reads its baked scenes'
// volumetric lightmap as it always did. Off, the lightmap is neither read from the cache nor made —
// every reader of it answers black, the image a scene baked with none draws —; the stop gives back
// the lightmap read (the reader forgotten) and its resources (retired, destroyed at once outside a
// frame), and the start reads and makes it again. The lightmap draws no pass of its own beside the
// lighting's, so the module's life has the session follow its word (`Engine.followModule('bakedLight')`); a
// session opened while it is off reads nothing.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { loadShadowsCode } from '../shadows/kit.fixture.ts'
import { BAKED_LIGHT_MODULE } from '../../../../sdk-core/src/modules/bakedLight/descriptor.ts'
import { MODULE_SETTING_FAMILIES } from '../../../../sdk-core/src/modules/settingFamilies.ts'
import type { VolumetricLightmapData } from '../../../../sdk-core/src/lighting/volumetricLightmapFile.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import { litSession, servedFamily, settleImages, turn } from '../../frame/slots/passSlot.fixture.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { pipelinesCompiling, swapsSettled } from '../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { standInWorld } from '../../session/world/standInSession.fixture.ts'
import { unmetered } from '../../geometry/cluster/byteMeter.ts'
import {
  lightmapAtOpen,
  volumetricLightmapReader,
  type VolumetricLightmapReader,
} from './fileLoad.ts'
import { followBakedLight, volumetricLightmapOf } from './frame.ts'
import { settingsWritten } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { visualizeStateOf } from './visualizeState.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { destroyRetired, openEncoder } from '../../gpu/core/frameRetire.ts'
import { createBakedLightGate } from './world/engine.ts'

/** A layer of `texels` texels of `bytes` bytes each, every byte `fill`. */
const layer = <F extends string>(format: F, texels: number, bytes: number, fill: number) => ({
  format,
  bytes: new Uint8Array(texels * bytes).fill(fill),
})

/** A lightmap of one brick of 4³ samples (5³ padded texels) over a box of 4 m, its indirection one
 *  texel, every brick in its layers: no cell to stream. */
const LIGHTMAP: VolumetricLightmapData = {
  brickSize: 4,
  min: [-2, -2, -2],
  max: [2, 2, 2],
  indirectionSize: [1, 1, 1],
  atlasSize: [5, 5, 5],
  indirection: layer('rgba8uint', 1, 4, 0),
  ambient: layer('rg11b10ufloat', 125, 4, 1),
  coefficients: Array.from({ length: 6 }, () => layer('rgba8unorm', 125, 4, 128)),
}

type Session = ReturnType<typeof litSession>

/** The lightmap's resources `session`'s device made and has not destroyed: its nine textures, its
 *  view block and the target the lighting's gather leaves its light in. */
const lightmapHeld = ({ gpu }: Session) =>
  [...gpu.textures, ...gpu.buffers].filter(
    (made) =>
      made.label?.startsWith('Trillion3D volumetric lightmap') && !gpu.destroyed.includes(made),
  ).length

/** The lightmap `session`'s lit image reads, read again at each call: an assertion on it narrows no
 *  later read. */
const lightmapRead = ({ rt }: Session) => rt.volumetricLightmap

/** The cache's reader of the lightmap: each read counted (`reads`), each `forget` too. */
function lightmapFile() {
  const counts = { reads: 0, forgets: 0 }
  const read: VolumetricLightmapReader = Object.assign(
    () => (counts.reads++, Promise.resolve({ data: LIGHTMAP })),
    { forget: () => void counts.forgets++ },
  )
  return { read, counts }
}

/** The lit quad's session over a world's modules whose baked light's life (`createSlotLife`) tells
 *  `session`, once opened, to follow the word; `open` makes it as the world's opening would, the
 *  lightmap read beside the manifest while the module runs (`lightmapAtOpen`). */
function bakedWorld(t: TestContext, context: Partial<EngineContext> = {}) {
  const gate = createBakedLightGate()
  const followed: boolean[] = []
  const file = lightmapFile()
  let session: Session | undefined
  const life = createSlotLife(gate, () => {
    if (session) followed.push(session.backend.followModule('bakedLight'))
  })
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { bakedLight: life },
  })
  t.after(async () => {
    modules.dispose()
    await session?.close()
  })
  const open = async () => {
    const read = await lightmapAtOpen({ bakedLightGate: gate }, file.read)
    session = litSession({
      bakedLightGate: gate,
      volumetricLightmapFile: file.read,
      volumetricLightmapData: read?.data,
      ...context,
    })
    modules.opened()
    await session.backend.prepare()
    return session
  }
  return { gate, followed, modules, open, counts: file.counts }
}

test('the baked light module is on by default, with no part; the lightmap settings are its own', () => {
  const { name, enabledByDefault, requires, parts } = BAKED_LIGHT_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['bakedLight', true, [], []])
  assert.equal(MODULE_SETTING_FAMILIES.volumetricLightmap, 'bakedLight')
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
  const none = volumetricLightmapReader(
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
  assert.equal(session.rt.context.volumetricLightmapData, undefined, 'the lightmap read let go')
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
  assert.equal(volumetricLightmapOf(session.rt, session.gpu.device), undefined)
})

test('the setting off with the module on makes none, and asks no read after a stop', async (t) => {
  const world = bakedWorld(t, { volumetricLightmap: false })
  const session = await world.open()
  await settleImages(session)
  assert.equal(world.counts.reads, 1, 'the opening read alone, as before the module')
  assert.equal(lightmapHeld(session), 0, 'nothing made')
  world.modules.page.set('bakedLight', false)
  assert.deepEqual(world.followed, [false], 'the read let go, nothing made: no image asked')
  assert.equal(session.rt.context.volumetricLightmapData, undefined, 'the read let go all the same')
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
    told.mock.calls.filter(({ arguments: [cause] }) => cause === CAUSE.volumetricLightmap).length
  world.modules.page.set('bakedLight', true)
  session.backend.render(cameraAt(0, 5))
  await turn()
  assert.equal(landings(), 1, 'the file read, told')
  session.backend.render(cameraAt(0.02, 5))
  assert.ok(rt.volumetricLightmap?.gpu, 'its textures made')
  assert.equal(pipelinesCompiling(device), false, 'no frame held on its programs')
  assert.equal(volumetricLightmapOf(rt, device), undefined, 'read by no image meanwhile')
  await swapsSettled(device)
  assert.equal(landings(), 2, 'the set landed, told once')
  session.backend.render(cameraAt(0.04, 5))
  assert.equal(volumetricLightmapOf(rt, device), rt.volumetricLightmap?.gpu, 'read once landed')
  await session.backend.flush()
  assert.equal(landings(), 2, 'nothing more told')
})

// Caught: each reader of a frame resolving the lightmap again — the gate, the programs, the cells
// near the eye (`update`), four times an image.
test('the lightmap is resolved once a frame for every pass that reads it, anew after a stop', async (t) => {
  const world = bakedWorld(t)
  const session = await world.open()
  await settleImages(session)
  const { rt } = session
  const device = rt.gpu.device!
  const made = rt.volumetricLightmap!.gpu!
  const update = t.mock.method(made, 'update')
  for (let read = 0; read < 3; read++) assert.equal(volumetricLightmapOf(rt, device), made)
  assert.equal(update.mock.callCount(), 1, 'its cells followed once')
  world.modules.page.set('bakedLight', false)
  assert.equal(volumetricLightmapOf(rt, device), undefined, 'none read once stopped, same frame')
})

test("the lightmap never leaves the image when the shadows' code arrives after the first image", async (t) => {
  const served = servedFamily('shadows', loadShadowsCode)
  t.after(served.restore)
  const world = bakedWorld(t, { shadowQuality: 0 })
  const session = await world.open()
  await settleImages(session)
  const { rt } = session
  const device = rt.gpu.device!
  assert.ok(rt.volumetricLightmap?.gpu, 'its textures made')
  assert.equal(volumetricLightmapOf(rt, device), rt.volumetricLightmap.gpu, 'read by the image')
  served.open()
  await served.demand.load()
  for (let image = 0; image < 3; image++) {
    session.backend.render(cameraAt(image * 0.02, 5))
    assert.equal(volumetricLightmapOf(rt, device), rt.volumetricLightmap?.gpu, 'still read')
  }
})

// Caught: the predicate read through the last image's reading of the settings (`settingsOf`),
// which still says off: the start asked no image.
test('the setting turned on after the last image, then the module started: an image asked', async (t) => {
  const world = bakedWorld(t, { volumetricLightmap: false })
  const session = await world.open()
  await settleImages(session)
  world.modules.page.set('bakedLight', false)
  Object.assign(session.rt.context, { volumetricLightmap: true })
  settingsWritten(session.rt.context)
  world.modules.page.set('bakedLight', true)
  assert.deepEqual(world.followed, [false, true], 'the start reads the setting as written now')
})

test('the start asks no image of a session whose scene baked no lightmap', async (t) => {
  const world = bakedWorld(t, {
    volumetricLightmapFile: undefined,
    volumetricLightmapData: undefined,
  })
  const session = await world.open()
  await settleImages(session)
  world.modules.page.set('bakedLight', false)
  world.modules.page.set('bakedLight', true)
  assert.deepEqual(world.followed, [false, false], 'nothing held, nothing to draw again')
})

test("a world's word on the baked light has its open session follow it, no other module's release", (t) => {
  const { world, told } = standInWorld(t)
  t.after(() => world.dispose())
  const said = told.said.length
  world.modules.set('bakedLight', false)
  assert.deepEqual(told.said.slice(said), ['bakedLight'], 'the stop followed, nothing else')
  const frames = told.frames
  world.modules.set('bakedLight', true)
  assert.deepEqual(told.said.slice(said), ['bakedLight', 'bakedLight'], 'the start too')
  assert.equal(told.frames, frames + 1, 'an image asked')
})

test('a session opened while the baked light is off and held nothing is asked no image', (t) => {
  const { world, told, opened } = standInWorld(t, { open: false })
  t.after(() => world.dispose())
  told.held = false
  const said = told.said.length
  world.modules.set('bakedLight', false)
  opened()
  // The modules off by default (the path tracing, the sampled lighting) are told as it opens too.
  const followed = told.said.slice(said).filter((name) => name === 'bakedLight')
  assert.deepEqual([followed.length, told.frames], [1, 0])
})

/** A runtime the baked light module was just stopped for, holding a lightmap of `bytes` on `device`
 *  whose dispose counts on `disposed` and runs `then`. */
const stoppedHolding = (
  device: GPUDevice | undefined,
  disposed: { count: number },
  bytes = 64,
  then = () => {},
) =>
  ({
    context: { bakedLightGate: { drawn: false } },
    gpu: { device },
    volumetricLightmap: { gpu: { bytes, dispose: () => (disposed.count++, then()) } },
  }) as never

// Caught: the lightmap wrapped in a resource of no bytes, which the ledger counts 0 given back
// until the image's submit (`room` 28, not 128).
test("the stop retires the lightmap whole, its bytes given back to the budget at once, destroyed once the image settled", () => {
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 128 })
  const made = device.createBuffer({ size: 100, usage: GPUBufferUsage.STORAGE })
  const disposed = { count: 0 }
  const image = openEncoder(device, () => device.createCommandEncoder())
  assert.equal(followBakedLight(stoppedHolding(device, disposed, 100, () => made.destroy())), true)
  assert.deepEqual([ledger.bytes, ledger.room, disposed.count], [100, 128, 0], 'live, given back')
  destroyRetired(device, image)
  assert.deepEqual([ledger.bytes, ledger.room, disposed.count], [0, 128, 1], 'destroyed once')
})

// Caught: the stop that returned early with no device, leaving the lightmap undisposed — its cells'
// reads under way never aborted, its data kept for the session — and the spheres' block standing.
test('a stop after the device was lost disposes the lightmap and the spheres at once', () => {
  const { device, destroyed } = fakeDevice()
  const disposed = { count: 0 }
  const rt = stoppedHolding(undefined, disposed)
  const { buffer } = visualizeStateOf(rt, device).block
  assert.equal(followBakedLight(rt), true)
  assert.equal(disposed.count, 1, 'the lightmap disposed')
  assert.equal(destroyed.includes(buffer), true, "the spheres' block destroyed")
})
