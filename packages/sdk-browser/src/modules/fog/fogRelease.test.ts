// What the fog's code gives back (`release.ts`, the pass slots' `release`): the module's stop,
// reached outside any frame (`Engine.releasePassSlot`), gives back all the session holds of the
// fog's code — each view's local volumes' lists and plan, its volume's GPU work and history, the
// sun's light function drawn for it —, retired with the image that may still name them, and answers
// whether it held any; the next image makes them again; the session's close gives them back as one
// step of the pass slots'.
import test from 'node:test'
import assert from 'node:assert/strict'
import { servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { passSlotEngine } from '../../frame/slots/run.ts'
import { destroyAllRetired, destroyRetired, openEncoder } from '../../gpu/core/frameRetire.ts'
import { disposeViewPasses } from '../../frame/backend/state/viewSwitch.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { FogRead } from '../../lighting/fog/read.ts'
import { loadFogCode } from './kit.fixture.ts'
import { drawnUntil, fogSession } from './fogSession.fixture.ts'
import { disposeLocalFog, type LocalFogGpu } from '../../frame/render/localFogGpu.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'

/** Draws images of `fog`'s session until its view holds the lists' buffer (`drawnUntil`). */
const drawnUntilTiled = (fog: ReturnType<typeof fogSession>) =>
  drawnUntil(fog, () => !!fog.session.rt.gpu.localFog?.tiles)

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
    assert.equal(rt.gpu.localFog, undefined, "the view's lists and plan given back")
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
  const gpu = { localFog: { tiles } as LocalFogGpu } as { localFog?: LocalFogGpu }
  const image = openEncoder(device, () => ({}) as GPUCommandEncoder)
  disposeViewPasses(gpu as never, device)
  assert.deepEqual([destroyed, gpu.localFog], [[], undefined], 'forgotten, standing')
  destroyRetired(device, image)
  assert.deepEqual(destroyed, ['tiles'], 'destroyed once that image settled')
})

test("with no device, the local volumes' lists go at once, the one release the fog's stop retires through", () => {
  const destroyed: string[] = []
  const tiles = { destroy: () => void destroyed.push('tiles') } as unknown as GPUBuffer
  const gpu = { localFog: { tiles } as LocalFogGpu } as { localFog?: LocalFogGpu }
  assert.equal(disposeLocalFog(gpu), true, 'it held them')
  assert.deepEqual(
    [destroyed, gpu.localFog],
    [['tiles'], undefined],
    'destroyed at once, forgotten',
  )
  assert.equal(disposeLocalFog(gpu), false, 'nothing left')
})
