// The tessellation's buffers declare the bytes they hold (`bytes`): what the device made for them,
// so a retire of the tessellation whole (`retireDisposable`, the module's stop) gives the ledger
// back exactly what it counts — where a wrapper of no bytes gave it none back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { createTessellationResources } from './resources.ts'

test("the tessellation's buffers declare the bytes the device made for them", () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device)
  const resources = createTessellationResources(device, { candidate: 64, visible: 64, records: 4 })
  assert.equal(resources.bytes, ledger.bytes, 'as made')
  resources.keepOccluded()
  assert.equal(resources.bytes, ledger.bytes, 'the occluded patches grown, followed')
  resources.dispose()
  assert.equal(ledger.bytes, 0)
})
