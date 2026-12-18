// The release proof of a part the engine lets go: its bytes given back to the device ledger's room
// at once, still live while the image that may name them runs, destroyed once it settled.
import assert from 'node:assert/strict'
import type { GpuDeviceLedger } from './deviceLedger.ts'
import { destroyRetired, openEncoder } from './frameRetire.ts'

/** `release` run while an image is open on `device`: the `freed` bytes it lets go (every byte
 *  `ledger` holds unless said) are given back to its room at once, kept live while that image may
 *  name them, and destroyed once the image settled, given back once. */
export function givenBackWhole(
  device: GPUDevice,
  ledger: GpuDeviceLedger,
  release: () => void,
  freed = ledger.bytes,
) {
  const held = ledger.bytes,
    room = ledger.room
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  release()
  assert.equal(ledger.room - room, freed, 'every byte let go given back to the room at once')
  assert.equal(ledger.bytes, held, 'still live while the image may name them')
  destroyRetired(device, encoder)
  assert.equal(ledger.bytes, held - freed, 'all destroyed once no image may name them')
  assert.equal(ledger.room - room, freed, 'given back once')
}
