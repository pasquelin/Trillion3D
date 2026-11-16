// What the reservoir gather holds of a view (`heldOf`): its resources counted in the view's bytes
// (`viewStateBytes`), admitted by the device's budget (`reservoirResourcesOf`, `ledgerAdmitted`), and
// the bounce's stop told whether the view held any (`releaseReservoirGather`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuDeviceLedger } from '../../../gpu/core/deviceLedger.ts'
import { viewStateBytes } from '../../../frame/backend/state/viewState.ts'
import { heldOf, releaseReservoirGather, reservoirResourcesOf } from './frame.ts'

/** A view's share of the GPU group, drawn at 64 × 32. */
const viewGpu = () => ({ viewKey: undefined as object | undefined, targetSize: [64, 32] })

// Caught: the stop answering whether a state stood, which an idle gather leaves without resources:
// the stop then says "held" and an image is drawn again for nothing.
test('the stop says a view held the gather only where it held its resources', () => {
  const gpu = viewGpu()
  heldOf({ gpu } as never)
  assert.equal(releaseReservoirGather(gpu), false, 'a state the idle gather emptied')
  let disposed = 0
  heldOf({ gpu } as never).resources = { bytes: 64, dispose: () => void disposed++ } as never
  assert.equal(releaseReservoirGather(gpu), true, 'a state holding resources')
  assert.equal(disposed, 1, 'given back')
})

// Caught: the gather's state kept with no count of its bytes: the view's bytes, funding and metrics
// left its pools and textures out.
test("the view's bytes count the gather's resources", () => {
  const gpu = viewGpu()
  heldOf({ gpu } as never).resources = { bytes: 640, dispose() {} } as never
  assert.equal(viewStateBytes(gpu), 640)
})

// Caught: the resources made outside the budget's admission: a budget too small for them throws its
// refusal through the image instead of leaving the pixels to the sky light.
test("the budget admits the gather's resources, as many bytes as it counts; refused, none are made", () => {
  const small = fakeDevice()
  installGpuDeviceLedger(small.device, { limit: () => 1024 })
  const refused = { gpu: viewGpu() }
  assert.equal(
    reservoirResourcesOf(refused as never, small.device, heldOf(refused as never), 1),
    undefined,
  )
  const roomy = fakeDevice()
  const ledger = installGpuDeviceLedger(roomy.device, { limit: () => 1 << 30 })
  const admitted = { gpu: viewGpu() }
  const made = reservoirResourcesOf(admitted as never, roomy.device, heldOf(admitted as never), 1)
  assert.ok(made, 'made')
  assert.equal(made.bytes, ledger.bytes, 'its bytes as the ledger counts them')
})
