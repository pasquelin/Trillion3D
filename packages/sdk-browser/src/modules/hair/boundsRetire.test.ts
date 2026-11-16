// The strands' bounds a view gives back (`HairBoundsGpu.retire`) retire each buffer with its bytes:
// the budget has them back at once, the image being encoded may still name them until its submit;
// where the bounds were retired whole, no entry of the ledger, giving back no byte.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { destroyRetired, openEncoder } from '../../gpu/core/frameRetire.ts'
import { createHairBounds } from './boundsPass.ts'

test("the strands' bounds given back return all their bytes to the budget, destroyed after the image", () => {
  const gpu = fakeDevice()
  const device = gpu.device as unknown as GPUDevice
  const ledger = installGpuDeviceLedger(device, { limit: () => 1 << 30 })
  const room = ledger.room
  const bounds = createHairBounds(device, 4, false)
  assert.ok(ledger.room < room, 'its buffers counted')
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  bounds.retire(device)
  assert.equal(ledger.room, room, 'every byte given back to the room at once')
  assert.equal(gpu.destroyed.length, 0, 'none destroyed while the image may name it')
  destroyRetired(device, encoder)
  assert.equal(ledger.bytes, 0, 'destroyed once the image was submitted')
  assert.equal(gpu.destroyed.length, 7, 'its six buffers and its camera block')
})
