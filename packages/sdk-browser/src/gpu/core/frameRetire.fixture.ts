import assert from 'node:assert/strict'
import type { GpuDeviceLedger, HeldAllocation } from './deviceLedger.ts'
import { destroyAllRetired, destroyRetired, openEncoder, retireDisposable } from './frameRetire.ts'

export const encoder = () => ({}) as GPUCommandEncoder
/** An encoder made and open on `device`, as an image part is. */
export const opened = (device: GPUDevice) => openEncoder(device, encoder)

/** `part` retired whole by the image that named it (`retireDisposable`), the next image encoded
 *  while that one settles: once it settled, `ledger` is back at `before`, none of the part's bytes
 *  held behind the next image. Every image settled after. */
export function retiredWholeBehindNext(
  device: GPUDevice,
  part: HeldAllocation,
  ledger: GpuDeviceLedger,
  before: number,
) {
  const image = openEncoder(device, () => device.createCommandEncoder())
  retireDisposable(device, part)
  // The next image is encoded while the one that named the part settles.
  const next = openEncoder(device, () => device.createCommandEncoder())
  destroyRetired(device, image)
  assert.equal(ledger.bytes, before, 'every byte destroyed, none held behind the next image')
  destroyRetired(device, next)
  destroyAllRetired(device)
}
