// A periodic readback's sample copied in an image never submitted — a frame abandoned — stayed pending for good: every frame after it
// was told no sample was due, and the counters behind it (the tessellation's losses, the meshes' grid's scatter count) were never read
// again (#1572). A copy still pending at a later frame was never submitted: it is let go, and the next sample takes its buffer.
// One whose encoder is dropped is let go with it: the next image's submit mapped a buffer nothing was copied into, and read it as counts.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { commitSubmitted, dropSubmitted } from './frameRetire.ts'
import { createGpuPeriodicReadback } from './periodicReadback.ts'

/** A readback of 12 bytes over a source that holds 7, 9 and 11, what it read, and an image's encoder. */
function sampling() {
  const { device, copies } = fakeDevice() as unknown as {
    device: GPUDevice
    copies: { fromOffset: number; toOffset: number }[]
  }
  const source = device.createBuffer({
    size: 12,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
  })
  device.queue.writeBuffer(source, 0, new Uint32Array([7, 9, 11]))
  const reads: number[][] = []
  const counts = createGpuPeriodicReadback(device, { label: 'counts', bytes: 12 }, (mapped) => {
    reads.push([...new Uint32Array(mapped, 0, 3)])
  })
  return { source, counts, copies, reads, encoder: () => device.createCommandEncoder() }
}
const mapped = () => new Promise((done) => setTimeout(done, 0))

test('the copies of one image follow each other, whether it is noted before the first or between two', async () => {
  const { source, counts, copies, reads, encoder } = sampling()
  for (const [image, notedAfter] of [
    [0, 0],
    [15, 1],
    [30, 3],
  ]) {
    assert.ok(counts.due(image), `image ${image}`)
    const image0 = encoder()
    for (let k = 0; k < 3; k++) {
      if (k === notedAfter) counts.sampled(image)
      assert.ok(counts.copy(image0, source, k * 4, 4))
    }
    if (notedAfter === 3) counts.sampled(image)
    assert.deepEqual(
      copies.slice(-3).map((c) => c.toOffset),
      [0, 4, 8],
      `noted after ${notedAfter} copies`,
    )
    commitSubmitted(image0)
    await mapped()
  }
  assert.equal(reads.length, 3)
})

test('a sample copied in an image dropped is never read: the image after it maps nothing, and the next sample is read', async () => {
  const { source, counts, reads, encoder } = sampling()
  const dropped = encoder()
  counts.sampled(0)
  counts.copy(dropped, source, 0, 12)
  dropSubmitted(dropped)
  // The image after it is submitted: every reader of the frame is told so.
  counts.submitted()
  await mapped()
  assert.deepEqual(reads, [], 'nothing was copied: nothing is read')
  assert.equal(counts.ready, false)
  assert.ok(counts.due(15))
  const next = encoder()
  counts.sampled(15)
  counts.copy(next, source, 0, 12)
  commitSubmitted(next)
  counts.submitted()
  await mapped()
  assert.deepEqual(reads, [[7, 9, 11]], 'read once')
})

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
