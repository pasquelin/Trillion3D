// The release proof of a part the engine lets go: its bytes given back to the device ledger's room
// at once, still live while the image that may name them runs, destroyed once it settled.
import assert from 'node:assert/strict'
import type { GpuDeviceLedger } from './deviceLedger.ts'
import { destroyRetired, openEncoder } from './frameRetire.ts'

/** `release` run while an image is open on `device`: every byte `ledger` holds is given back to its
 *  room at once, kept live while that image may name it, and destroyed once the image settled. */
export function givenBackWhole(device: GPUDevice, ledger: GpuDeviceLedger, release: () => void) {
  const held = ledger.bytes,
    room = ledger.room
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  release()
  assert.equal(ledger.room - room, held, 'every byte given back to the room at once')
  assert.equal(ledger.bytes, held, 'still live while the image may name them')
  destroyRetired(device, encoder)
  assert.equal(ledger.bytes, 0, 'all destroyed once no image may name them')
}
