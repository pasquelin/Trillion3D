// A view let go gives back its fog volume, its cubemap, its fog textures and its translucency
// volume retired whole on the session's device (`disposeViewPasses`, `disposeFogVolume`,
// `disposeFogSeparate`, `disposeTranslucencyVolume`): an image still encoded may name them, so they
// stand until it settles, none destroyed under it, while their bytes go back to the budget at once;
// with no device, none can name them, and they go at once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { installGpuDeviceLedger } from '../../../gpu/core/deviceLedger.ts'
import { destroyRetired, openEncoder } from '../../../gpu/core/frameRetire.ts'
import { disposeViewPasses } from './viewSwitch.ts'

installGpuGlobals()

/** A view's share of the GPU group holding the fog's volume and cubemap, its fog textures and its
 *  translucency volume, each part a buffer of its own on `device` whose dispose names it on
 *  `disposed`; the cubemap a texture. */
function viewHolding(device: GPUDevice, disposed: string[]) {
  const part = (name: string, size: number) => {
    const buffer = device.createBuffer({ size, usage: GPUBufferUsage.STORAGE })
    return { bytes: size, dispose: () => (disposed.push(name), buffer.destroy()) }
  }
  const texture = device.createTexture({
    size: { width: 1, height: 1, depthOrArrayLayers: 6 },
    format: 'rgba16float',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
  return {
    fogVolume: { gpu: part('fog volume', 100), cube: { made: { texture } } },
    fogSeparate: { gpu: part('fog textures', 200) },
    translucencyVolume: { gpu: part('translucency volume', 300) },
    texture,
  }
}

const PARTS = ['fog textures', 'fog volume', 'translucency volume']

test("a view let go retires its fogs' and its translucency volume's GPU work, given back to the budget at once and destroyed once the image that may name it settled", () => {
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 10_000 })
  const disposed: string[] = []
  const gpu = viewHolding(device, disposed)
  const live = ledger.bytes
  assert.ok(live >= 600, 'the parts and the cubemap counted live')
  const image = openEncoder(device, () => device.createCommandEncoder())
  disposeViewPasses(gpu as never, device)
  assert.deepEqual(
    [gpu.fogVolume, gpu.fogSeparate, gpu.translucencyVolume],
    [undefined, undefined, undefined],
    'the view holds none',
  )
  assert.deepEqual(disposed, [], 'standing while an image encoded may name them')
  assert.deepEqual([ledger.bytes, ledger.room], [live, 10_000], 'live, their bytes given back')
  destroyRetired(device, image)
  assert.deepEqual([...disposed].sort(), PARTS, 'each destroyed once that image settled')
  assert.deepEqual([ledger.bytes, ledger.room], [0, 10_000], 'given back once')
})

test("with no device, a view let go destroys its fogs' and its translucency volume's GPU work at once", () => {
  const { device } = fakeDevice()
  const disposed: string[] = []
  const gpu = viewHolding(device, disposed)
  let cubeDestroyed = false
  gpu.texture.destroy = () => void (cubeDestroyed = true)
  disposeViewPasses(gpu as never, undefined)
  assert.deepEqual([[...disposed].sort(), cubeDestroyed], [PARTS, true])
})
