// What the fog's code gives back (`release.ts`, the pass slots' `release`): the module's stop,
// reached outside any frame (`Engine.releasePassSlot`), gives back all the session holds of the
// fog's code — each view's local volumes' lists and plan, its volume's GPU work and history, the
// sun's light pattern drawn for it —, retired with the image that may still name them, and answers
// whether it held any; the next image makes them again; the session's close gives them back as one
// step of the pass slots'.
import test from 'node:test'
import assert from 'node:assert/strict'
import { servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { passSlotEngine } from '../../frame/slots/run.ts'
import {
  destroyAllRetired,
  destroyRetired,
  openEncoder,
  retireDisposable,
} from '../../gpu/core/frameRetire.ts'
import { disposeViewPasses } from '../../frame/backend/state/viewSwitch.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { FogRead } from '../../lighting/fog/read.ts'
import { loadFogCode } from './kit.fixture.ts'
import { drawnUntil, fogSession } from './fogSession.fixture.ts'
import { disposeFogSphere, type FogSphereGpu } from '../../frame/render/fogSphereGpu.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { createFogVolumeGpu } from './gpu.ts'
import { createFogVolumeResources } from './resources.ts'
import { createVoxelBuffers } from './voxelGpu.ts'
import { createSceneFogVolumeStore } from '../../../../sdk-core/src/scene/volume/store.ts'
import type { LandingGate } from '../../lighting/deferred/compileLedger.ts'

/** A frame gate nothing reads: the volume made here draws no view. */
const NO_GATE: LandingGate = { resourcesChanged() {} }

/** Draws images of `fog`'s session until its view holds the lists' buffer (`drawnUntil`). */
const drawnUntilTiled = (fog: ReturnType<typeof fogSession>) =>
  drawnUntil(fog, () => !!fog.session.rt.gpu.fogSphere?.tiles)

test("the fog's stop gives back the local volumes' lists of the session, retired with the image that may name them, and the next image makes them again", async () => {
  const served = servedFamily('fog', loadFogCode)
  served.open()
  const fog = fogSession()
  try {
    await fog.session.backend.prepare()
    assert.ok(await drawnUntilTiled(fog), "the lists' buffer made by the code")
    const { rt } = fog.session
    const device = rt.gpu.device!
    // An image held open for its slot, which may still name the lists.
    openEncoder(device, () => device.createCommandEncoder())
    const engine = passSlotEngine(rt)
    assert.equal(engine.releasePassSlot('fog'), true, 'it held them')
    assert.equal(rt.gpu.fogSphere, undefined, "the view's lists and plan given back")
    assert.equal(fog.liveTiles(), 1, 'none destroyed while an image may name them')
    destroyAllRetired(device)
    assert.equal(fog.liveTiles(), 0, 'all destroyed once none may')
    assert.equal(engine.releasePassSlot('fog'), false, 'nothing left to give back')
    assert.ok(await drawnUntilTiled(fog), 'made again by the next image')
    assert.equal(fog.published(), 1)
  } finally {
    fog.session.close()
    served.restore()
  }
})

test("the fog's stop gives back the volume's GPU work whole, and what the programs read the fog through names the stand-in volume, its cubemap kept", async () => {
  const { passSlot } = await loadFogCode()
  const given: string[] = []
  const none = { volume: { none: true }, cubemap: { white: true } } as unknown as FogRead
  const cubemap = {} as GPUTextureView
  const read = { ...none, cubemap, volume: {} as GPUTextureView }
  const gpu = {
    deferred: { placeholders: { fog: none } },
    fogVolume: { gpu: { dispose: () => void given.push('volume') }, revision: 3, read },
  }
  const view = {}
  const rt = { gpu, views: { active: view, main: view, persistent: [] } }
  // No device: nothing an image encodes may name the volume, which goes at once.
  assert.equal(passSlot.release!(rt as unknown as WebgpuPagesRuntime), true)
  assert.deepEqual(given, ['volume'], 'given back once')
  const state = gpu.fogVolume as { gpu?: unknown; revision?: number; read: FogRead }
  assert.deepEqual([state.gpu, state.revision], [undefined, undefined], 'its history with it')
  assert.equal(state.read.volume, none.volume, 'the stand-in volume read')
  assert.equal(state.read.cubemap, cubemap, "the fog's cubemap read still")
  assert.equal(passSlot.release!(rt as unknown as WebgpuPagesRuntime), false)
})

test("the fog's stop gives the volume's bytes back to the budget at once, though they stand till the image's submit", async () => {
  installGpuGlobals()
  const { passSlot } = await loadFogCode()
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 10_000 })
  const buffer = device.createBuffer({ size: 100, usage: GPUBufferUsage.STORAGE })
  const none = { volume: {}, cubemap: {} } as unknown as FogRead
  const gpu = {
    device,
    deferred: { placeholders: { fog: none } },
    fogVolume: { gpu: { bytes: 100, dispose: () => buffer.destroy() } },
  }
  const view = {}
  const rt = { gpu, views: { active: view, main: view, persistent: [] } }
  const image = openEncoder(device, () => device.createCommandEncoder())
  assert.equal(passSlot.release!(rt as unknown as WebgpuPagesRuntime), true)
  assert.deepEqual([ledger.bytes, ledger.room], [100, 10_000], 'live, its bytes given back')
  destroyRetired(device, image)
  assert.deepEqual([ledger.bytes, ledger.room], [0, 10_000], 'given back once')
})

test("the volume's GPU work counts every byte it holds — its passes' textures and buffers, its voxelisation's —, so its retire gives the budget all of them back at once", () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const limit = 1 << 30
  const ledger = installGpuDeviceLedger(device, { limit: () => limit })
  // What the passes are made of: the frame's buffer, both stand-ins and the traced lights' buffer.
  let before = ledger.bytes
  const resources = createFogVolumeResources(device, () => {}, NO_GATE)
  void resources.bakedStandIn
  void resources.tracedStandIn
  resources.tracedHeld(new Uint32Array(4), 4)
  assert.equal(resources.bytes, ledger.bytes - before, "the passes' every byte counted")
  // The voxelisation's: its frame, and the records and spans of an object written.
  before = ledger.bytes
  const voxel = createVoxelBuffers(device)
  const store = createSceneFogVolumeStore()
  store.add({ id: 'smoke' })
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  const settings = {
    volumetricFogVoxelizationSlicesPerPass: 8,
    volumetricFogVoxelizationShowOnlyPass: -1,
  }
  const camera = { depthViewProj: identity, world: identity, eye: [0, 0, 0] }
  assert.equal(voxel.write(store, camera, settings as never, { farEnd: 1000 } as never), 1)
  assert.equal(voxel.bytes, ledger.bytes - before, "the voxelisation's every byte counted")
  resources.dispose()
  voxel.dispose()
  // The volume's work whole, retired while an image may name it.
  before = ledger.bytes
  const none = { volume: {}, cubemap: {} } as unknown as FogRead
  const made = createFogVolumeGpu(device, () => {}, none, NO_GATE)
  assert.ok(made.bytes > 0, 'its frames made with it')
  assert.equal(made.bytes, ledger.bytes - before, 'every byte it holds counted')
  const image = openEncoder(device, () => device.createCommandEncoder())
  retireDisposable(device, made)
  assert.equal(ledger.room, limit - before, 'all given back to the budget at once')
  destroyRetired(device, image)
  assert.equal(ledger.bytes, before, 'all destroyed once the image settled')
})

test("a session's close gives back what its views hold of the fog's code", async () => {
  const served = servedFamily('fog', loadFogCode)
  served.open()
  const fog = fogSession()
  try {
    await fog.session.backend.prepare()
    assert.ok(await drawnUntilTiled(fog))
    await fog.session.backend.dispose()
    destroyAllRetired(fog.session.gpu.device)
    assert.equal(fog.liveTiles(), 0, "the lists' buffer destroyed")
  } finally {
    fog.session.close()
    served.restore()
  }
})

test("a view let go retires its local volumes' lists on the session's device, destroyed once the image that may name them settled", () => {
  const device = {} as GPUDevice
  const destroyed: string[] = []
  const tiles = { destroy: () => void destroyed.push('tiles') } as unknown as GPUBuffer
  const gpu = { fogSphere: { tiles } as FogSphereGpu } as { fogSphere?: FogSphereGpu }
  const image = openEncoder(device, () => ({}) as GPUCommandEncoder)
  disposeViewPasses(gpu as never, device)
  assert.deepEqual([destroyed, gpu.fogSphere], [[], undefined], 'forgotten, standing')
  destroyRetired(device, image)
  assert.deepEqual(destroyed, ['tiles'], 'destroyed once that image settled')
})

test("with no device, the local volumes' lists go at once, the one release the fog's stop retires through", () => {
  const destroyed: string[] = []
  const tiles = { destroy: () => void destroyed.push('tiles') } as unknown as GPUBuffer
  const gpu = { fogSphere: { tiles } as FogSphereGpu } as { fogSphere?: FogSphereGpu }
  assert.equal(disposeFogSphere(gpu), true, 'it held them')
  assert.deepEqual(
    [destroyed, gpu.fogSphere],
    [['tiles'], undefined],
    'destroyed at once, forgotten',
  )
  assert.equal(disposeFogSphere(gpu), false, 'nothing left')
})

test("the volume's passes retired whole are destroyed whole once the image that named them settled, the next one open: no texture retired a second time", () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 1 << 30 })
  const before = ledger.bytes
  const resources = createFogVolumeResources(device, () => {}, NO_GATE)
  const grid = { x: 4, y: 4, z: 4, pixelSize: 8 }
  assert.ok(resources.texturesOf(grid), 'its grid made')
  assert.ok(resources.tracedOf(grid, 1), 'its traced shadows made')
  const image = openEncoder(device, () => device.createCommandEncoder())
  retireDisposable(device, resources)
  // The next image is encoded while the one that named the volume settles.
  const next = openEncoder(device, () => device.createCommandEncoder())
  destroyRetired(device, image)
  assert.equal(ledger.bytes, before, 'every byte destroyed, none held behind the next image')
  destroyRetired(device, next)
  destroyAllRetired(device)
})
