// A view let go gives back its translucent light volume's textures retired whole on the session's device
// (`disposeViewPasses`, `disposeTranslucentBounce`, `retireDisposable`): an image still encoded may
// name them, so they stand until it settles, and none is destroyed under it, while their bytes go
// back to the budget at once; with no device, none can name them, and they go at once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { destroyRetired, openEncoder } from '../../gpu/core/frameRetire.ts'
import { disposeViewPasses } from '../../frame/backend/state/viewSwitch.ts'

/** A view's share of the GPU group holding a volume of `bytes` whose dispose counts on `disposed`
 *  and runs `then`. */
const holding = (disposed: { count: number }, bytes = 64, then = () => {}) => ({
  translucentBounce: { resources: { bytes, dispose: () => (disposed.count++, then()) } },
})

test('a view let go retires its translucent light volume, destroyed once the image that may name it settled', () => {
  const device = {} as GPUDevice
  const disposed = { count: 0 }
  const gpu = holding(disposed)
  const image = openEncoder(device, () => ({}) as GPUCommandEncoder)
  disposeViewPasses(gpu as never, device)
  assert.equal(gpu.translucentBounce, undefined, 'the view holds none')
  assert.equal(disposed.count, 0, 'standing while an image encoded may name it')
  destroyRetired(device, image)
  assert.equal(disposed.count, 1, 'destroyed once that image settled')
})

test('with no device, a view let go destroys its translucent light volume at once', () => {
  const disposed = { count: 0 }
  disposeViewPasses(holding(disposed) as never, undefined)
  assert.equal(disposed.count, 1)
})

test("a translucent light volume retired gives its bytes back to the budget at once, though live till the image's submit", () => {
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 128 })
  const made = device.createBuffer({ size: 100, usage: GPUBufferUsage.STORAGE })
  const disposed = { count: 0 }
  const image = openEncoder(device, () => device.createCommandEncoder())
  disposeViewPasses(holding(disposed, 100, () => made.destroy()) as never, device)
  assert.deepEqual([ledger.bytes, ledger.room], [100, 128], 'live, its bytes given back')
  destroyRetired(device, image)
  assert.deepEqual([ledger.bytes, ledger.room, disposed.count], [0, 128, 1], 'given back once')
})
