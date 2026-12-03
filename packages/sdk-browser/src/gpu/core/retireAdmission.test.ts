// A resource retired (`retire`) gives its bytes back to the ledger's admissions at once: what is
// made in its place before the submit that destroys it is admitted as the state that submit leaves,
// where a budget that holds one but not both refused it — while the ledger still counts both live
// until then (`GpuDeviceLedger.retiring`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuDeviceLedger } from './deviceLedger.ts'
import { gpuAllocator } from './resourceAllocator.ts'
import { destroyRetired, openEncoder, retire, retireDisposable } from './frameRetire.ts'

const buffer = (device: GPUDevice, size: number) =>
  device.createBuffer({ size, usage: GPUBufferUsage.STORAGE })

test('a buffer retired is given back to the budget until its submit, though counted live', () => {
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 128 })
  const held = buffer(device, 100)
  assert.throws(() => buffer(device, 100), /GPU_BUDGET_EXCEEDED/, 'two do not fit')
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  retire(device, held)
  assert.equal(ledger.room, 128, 'its bytes given back to the room')
  buffer(device, 100)
  assert.equal(ledger.bytes, 200, 'both live while the image may bind the one retired')
  destroyRetired(device, encoder)
  assert.deepEqual([ledger.bytes, ledger.room], [100, 28], 'destroyed: given back once')
  assert.throws(() => buffer(device, 100), /GPU_BUDGET_EXCEEDED/)
})

test('a set retired whole gives back the bytes it declares', () => {
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 128 })
  const parts = [buffer(device, 60), buffer(device, 40)]
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  retire(device, { retiredBytes: 100, destroy: () => parts.forEach((part) => part.destroy()) })
  buffer(device, 100)
  destroyRetired(device, encoder)
  assert.deepEqual([ledger.bytes, ledger.room], [100, 28])
})

test('a part retired whole (`retireDisposable`) gives back the bytes it holds, then destroys them once', () => {
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 128 })
  const parts = [buffer(device, 60), buffer(device, 40)]
  let disposed = 0
  const part = {
    bytes: 100,
    dispose: () => (disposed++, parts.forEach((made) => made.destroy())),
  }
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  retireDisposable(device, part)
  assert.equal(ledger.room, 128, 'its bytes given back to the room')
  buffer(device, 100)
  assert.deepEqual([ledger.bytes, disposed], [200, 0], 'live while the image may bind it')
  destroyRetired(device, encoder)
  assert.deepEqual(
    [ledger.bytes, ledger.room, disposed],
    [100, 28, 1],
    'destroyed: given back once',
  )
  retireDisposable(undefined, { bytes: 0, dispose: () => void disposed++ })
  assert.equal(disposed, 2, 'no device: disposed at once')
})

test('an allocator retired whole gives back the bytes of the textures it made', () => {
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 1 << 20 })
  const allocator = gpuAllocator(device, 'Trillion3D allocated')
  allocator.texture('a', [16, 16], 'rgba8unorm')
  allocator.texture('b', [8, 8], 'rgba16float')
  const held = ledger.bytes
  assert.equal(held, 16 * 16 * 4 + 8 * 8 * 8)
  const room = ledger.room
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  retire(device, allocator)
  assert.equal(ledger.room - room, held, 'its bytes given back to the room at once')
  destroyRetired(device, encoder)
  assert.deepEqual([ledger.bytes, ledger.room], [0, 1 << 20], 'destroyed: given back once')
})
