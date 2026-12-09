import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDeviceCore.ts'
import {
  installGpuDeviceLedger,
  type GpuDeviceLedger,
  type HeldAllocation,
} from './deviceLedger.ts'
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

/** `release` handed, while an image is encoded on a fake device whose budget is 128 bytes, a part
 *  of 100 bytes it retires: the part's bytes are given back to the budget at once though it stays
 *  live, and it is destroyed once, when that image settles. A part wrapped in a resource of no
 *  bytes would give back none until then (`room` 28, not 128). */
export function retiredBytesGivenBack(release: (device: GPUDevice, part: HeldAllocation) => void) {
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 128 })
  const made = device.createBuffer({ size: 100, usage: GPUBufferUsage.STORAGE })
  let disposed = 0
  const image = openEncoder(device, () => device.createCommandEncoder())
  release(device, { bytes: 100, dispose: () => (disposed++, made.destroy()) })
  assert.deepEqual([ledger.bytes, ledger.room, disposed], [100, 128, 0], 'live, given back')
  destroyRetired(device, image)
  assert.deepEqual([ledger.bytes, ledger.room, disposed], [0, 128, 1], 'destroyed once')
}
