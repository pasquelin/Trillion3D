import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { deviceOwner } from '../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'
import { claimGpuDevice } from './deviceOwners.ts'
import { installGpuDeviceLedger } from './deviceLedger.ts'
import { holdDeviceTenure } from './deviceTenure.ts'

/** Stand-ins `make` makes on a device's tenure, read by two sessions in turn: the first closes with
 *  nothing forgotten, the second gets what the first made (`same`, the very object by default), and
 *  none of the resources labelled `label` is destroyed till the tenure's end destroys `count` of
 *  them. What the first session made. */
export function tenureStandIns<T>(
  make: (device: GPUDevice) => T,
  label: RegExp,
  count: number,
  same = (next: T, made: T) => assert.equal(next, made, 'the next session binds the same'),
) {
  const gpu = fakeDevice()
  const destroyed = () =>
    gpu.destroyed.filter((resource) => label.test(resource.label ?? '')).length
  const world = holdDeviceTenure(gpu.device)
  const first = claimGpuDevice(gpu.device, deviceOwner())
  const ledger = installGpuDeviceLedger(first.device)
  const made = make(first.device)
  assert.deepEqual(ledger.sweep(), [], 'nothing forgotten at the close')
  first.release()
  const second = claimGpuDevice(gpu.device, deviceOwner())
  same(make(second.device), made)
  second.release()
  assert.equal(destroyed(), 0, 'none destroyed while the tenure holds')
  world()
  assert.equal(destroyed(), count, 'every stand-in destroyed at the tenure’s end')
  return made
}
