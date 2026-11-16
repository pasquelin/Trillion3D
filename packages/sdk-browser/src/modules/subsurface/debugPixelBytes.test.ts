// The subsurface view's reading of a pixel declares what it holds (`bytes`): its buffer and its
// readback's staging, so its retire whole (`retireDisposable`) gives back to the ledger exactly
// what the device made for it, at once, and the rest once no image may name them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { destroyRetired, openEncoder, retireDisposable } from '../../gpu/core/frameRetire.ts'
import { createSubsurfaceDebugPixel } from './debugPixel.ts'

test("the pixel reading's bytes are those the device made for it, given back at its retire", () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 1 << 20 })
  const pixel = createSubsurfaceDebugPixel(device)
  assert.ok(pixel.bytes > 0)
  assert.equal(pixel.bytes, ledger.bytes, 'its buffer and its staging, counted as made')
  const room = ledger.room
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  retireDisposable(device, pixel)
  assert.equal(ledger.room - room, ledger.bytes, 'every byte given back to the room at once')
  destroyRetired(device, encoder)
  assert.equal(ledger.bytes, 0)
})
