// The cloud material's textures land off the frame, where no image asks for them: as a program
// swapped in does, they are in the device's ledger meanwhile — a page's read waits for them — and
// their landing tells the frame gate once, so a view at rest is drawn again with its clouds. Before,
// nothing was told: a view at rest as they landed stayed without its clouds until something else
// drew it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import { swapsSettled } from '../../../lighting/deferred/compileLedger.ts'
import { createCloudMaterialGpu } from './materialGpu.ts'
import { tellingGate } from '../../../lighting/deferred/gatedDevice.fixture.ts'

test("the cloud textures' landing draws a view at rest again, once, and a page's read waits for it", async () => {
  const { device } = fakeDevice()
  const gate = tellingGate()
  const { told } = gate
  const material = createCloudMaterialGpu(device, () => {}, 8, gate)
  try {
    assert.equal(material.entries, undefined, 'generated off the frame')
    const waited = swapsSettled(device)
    assert.ok(waited, "a page's read waits for them")
    await waited
    assert.ok(material.entries, 'landed')
    assert.deepEqual(told, [CAUSE.programLanded], 'the view drawn again with them, once')
    assert.equal(swapsSettled(device), undefined, 'nothing left to wait for')
  } finally {
    material.dispose()
  }
})
