// The measure of the clusters' edges on a fake device (`measure.ts`): an image whose encoder is dropped lists its records again, even
// where the measure failed after taking them — a write the device refused —: the settlement is told before the list is taken.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { dropSubmitted } from '../../../gpu/core/frameRetire.ts'
import { createClusterMeasure } from './measure.ts'

// Mutant: `commitOnSubmit`/`onSettled` told after `take()`, red: the records a failed write took are lost.
test('records taken by an image whose write failed are listed again once it is dropped', async () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const measure = createClusterMeasure(device)
  await measure.ask()
  measure.queue(Uint32Array.from([1, 2, 3]), 3)
  const buffer = () => device.createBuffer({ size: 64, usage: GPUBufferUsage.STORAGE })
  const buffers = { indices: buffer(), positions: buffer(), info: buffer(), edges: buffer() }
  const encoder = device.createCommandEncoder()
  const write = device.queue.writeBuffer.bind(device.queue)
  device.queue.writeBuffer = () => {
    throw new Error('refused')
  }
  assert.throws(() => measure.encode(encoder, buffers), /refused/)
  device.queue.writeBuffer = write
  dropSubmitted(encoder)
  assert.equal(measure.pending, 3, 'listed again')
})
