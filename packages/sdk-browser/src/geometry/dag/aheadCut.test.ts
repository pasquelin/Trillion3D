// The opening cut asked ahead (`dagStagesAhead`) is let go by the making of the first cut: taken
// where it was asked for the same switch, else dropped, so no later cut reads it; one whose
// layouts or module the device refused is kept for none, the making making its own anew.
import test from 'node:test'
import assert from 'node:assert/strict'
import { dagStagesAhead } from './pipeline.ts'
import { aheadCutOcclusion, takeAheadCut } from './aheadCut.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'

/** The turns a scope's pop takes to be judged. */
const judged = () => new Promise((resolve) => setTimeout(resolve, 0))

test('the first cut of the same switch takes the cut asked ahead, once', async () => {
  const { device } = fakeDevice()
  dagStagesAhead(device, false)
  await judged()
  const occlusion = aheadCutOcclusion(device)
  assert.ok(occlusion, 'its occlusion binds the layout made ahead')
  assert.ok(takeAheadCut(device, false, occlusion), 'taken by the first cut')
  assert.equal(takeAheadCut(device, false, occlusion), undefined, 'a later cut makes its own')
})

test('a first cut of another switch drops the cut asked ahead: no later cut reads it', async () => {
  const { device } = fakeDevice()
  dagStagesAhead(device, false)
  await judged()
  const occlusion = aheadCutOcclusion(device)!
  assert.equal(takeAheadCut(device, true, occlusion), undefined, 'not taken')
  assert.equal(aheadCutOcclusion(device), undefined, 'dropped')
})

test('a cut asked ahead whose scope the device refused is kept for none', async () => {
  const { device } = fakeDevice()
  const refusal = { message: 'Invalid BindGroupLayout' } as GPUError
  device.popErrorScope = async () => refusal
  dagStagesAhead(device, false)
  assert.ok(aheadCutOcclusion(device), 'kept while its scope is judged')
  await judged()
  assert.equal(aheadCutOcclusion(device), undefined, 'dropped once refused')
})
