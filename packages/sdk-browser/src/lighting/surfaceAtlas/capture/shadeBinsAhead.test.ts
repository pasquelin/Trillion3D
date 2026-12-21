// The capture's bins compiled off the frame (`shadeBinsAhead`): bins that land after their shading
// was disposed, as an atlas remade or refused by the budget while they compiled, are disposed then.
// Mutant: the landing ignores `disposed`, red: the late bins' buffers stay held on the device.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shadeBinsAhead } from './shade.ts'
import type { ShadeBins } from '../../../materials/classes/shadeBins.ts'
import { createDeferred } from '../../../../../sdk-core/src/runtime/deferred.ts'
import { turns } from '../../../../../../tests/kit/turns.ts'

const device = {} as GPUDevice

/** Bins whose disposal counts in `disposed`, all they are read for here. */
const countedBins = (disposed: { count: number }) =>
  ({ dispose: () => void disposed.count++ }) as unknown as ShadeBins

test('bins that land after the shading is disposed are disposed as they land, and never kept', async () => {
  const landing = createDeferred<ShadeBins>()
  const disposed = { count: 0 }
  const made = shadeBinsAhead(device, () => landing.promise)
  made.disposed = true
  landing.resolve(countedBins(disposed))
  await turns(1)
  assert.equal(disposed.count, 1, 'the late bins disposed')
  assert.equal(made.bins, undefined, 'none kept')
})

test('bins that land while the shading lives are kept, not disposed', async () => {
  const disposed = { count: 0 }
  const made = shadeBinsAhead(device, async () => countedBins(disposed))
  await turns(1)
  assert.ok(made.bins, 'kept')
  assert.equal(disposed.count, 0)
})
