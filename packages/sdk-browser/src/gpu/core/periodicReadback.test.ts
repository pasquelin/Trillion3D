// A periodic readback's sample copied in an image never submitted — a frame abandoned — stayed pending for good: every frame after it
// was told no sample was due, and the counters behind it (the reflections' census, the meshes' grid's scatter count) were never read
// again (#1572). A copy still pending at a later frame was never submitted: it is let go, and the next sample takes its buffer.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createGpuPeriodicReadback } from './periodicReadback.ts'

test('a sample copied in an image never submitted does not stop the samples after it, whose copies start at the buffer’s start', async () => {
  const { device, copies } = fakeDevice() as unknown as {
    device: GPUDevice
    copies: { fromOffset: number; toOffset: number }[]
  }
  const source = device.createBuffer({
    size: 8,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
  })
  device.queue.writeBuffer(source, 0, new Uint32Array([7, 9]))
  let read: number[] = []
  const counts = createGpuPeriodicReadback(device, { label: 'counts', bytes: 8 }, (mapped) => {
    read = Array.from(new Uint32Array(mapped, 0, 2))
  })
  // Frame 0 samples, copies, and is abandoned: never submitted.
  assert.ok(counts.due(0))
  counts.sampled(0)
  assert.ok(counts.copy(device.createCommandEncoder(), source, 0, 4))
  assert.equal(counts.due(1), false, 'the interval has not run')
  assert.ok(counts.due(15), 'fifteen frames on, a sample is due again')
  counts.sampled(15)
  const encoder = device.createCommandEncoder()
  assert.ok(counts.copy(encoder, source, 0, 4))
  assert.ok(counts.copy(encoder, source, 4, 4))
  assert.deepEqual(
    copies.slice(-2).map((c) => c.toOffset),
    [0, 4],
    'the frame’s copies from the start',
  )
  counts.submitted()
  await new Promise((done) => setTimeout(done, 0))
  assert.deepEqual(read, [7, 9], 'mapped and read')
  assert.equal(counts.due(16), false, 'read: the interval runs from the last sample')
  assert.ok(counts.due(30))
})
