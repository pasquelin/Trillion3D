// The kit's buffers map as a device maps them: a range asked of a mapping is those bytes alone, a
// write mapping's and a creation's reach the buffer at `unmap`, a read mapping's never, and every
// range handed is detached at `unmap`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from './fakeDevice.ts'
import type { FakeBuffer } from './fakeRecords.ts'

/** The bytes `buffer` holds, as the device's copies and kernels read them. */
const bytes = (buffer: GPUBuffer) => [...(buffer as unknown as FakeBuffer).data]

test('a range asked of a mapping is those bytes alone; a read mapping writes nothing back', async () => {
  const { device } = fakeDevice()
  const usage = GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST
  const buffer = device.createBuffer({ size: 16, usage })
  device.queue.writeBuffer(
    buffer,
    0,
    Uint8Array.from({ length: 16 }, (_, i) => i),
  )
  await buffer.mapAsync(GPUMapMode.READ, 8, 8)
  const range = buffer.getMappedRange(8, 4)
  assert.deepEqual([...new Uint8Array(range)], [8, 9, 10, 11], 'the four bytes from the eighth')
  assert.throws(() => buffer.getMappedRange(4, 4), { name: 'OperationError' }, 'outside the map')
  new Uint8Array(range).fill(255)
  buffer.unmap()
  assert.deepEqual(bytes(buffer).slice(8, 12), [8, 9, 10, 11], 'a read mapping writes nothing')
})

test('a buffer mapped at its creation, or for writing, takes what its range was written at unmap', async () => {
  const { device } = fakeDevice()
  const usage = GPUBufferUsage.COPY_SRC
  const made = device.createBuffer({ size: 8, usage, mappedAtCreation: true })
  new Uint8Array(made.getMappedRange(4, 4)).set([1, 2, 3, 4])
  assert.deepEqual(bytes(made), [0, 0, 0, 0, 0, 0, 0, 0], 'nothing reaches it while mapped')
  made.unmap()
  assert.deepEqual(bytes(made), [0, 0, 0, 0, 1, 2, 3, 4], 'the range where it was asked')
  const written = device.createBuffer({ size: 8, usage: usage | GPUBufferUsage.MAP_WRITE })
  await written.mapAsync(GPUMapMode.WRITE, 0, 4)
  new Uint8Array(written.getMappedRange(0, 4)).set([5, 6, 7, 8])
  written.unmap()
  assert.deepEqual(bytes(written), [5, 6, 7, 8, 0, 0, 0, 0])
})

test('every range a mapping handed is detached at unmap: a reader that kept one reads nothing', async () => {
  const { device } = fakeDevice()
  const buffer = device.createBuffer({ size: 8, usage: GPUBufferUsage.MAP_READ })
  await buffer.mapAsync(GPUMapMode.READ)
  const ranges = [buffer.getMappedRange(0, 4), buffer.getMappedRange(4, 4)]
  buffer.unmap()
  assert.deepEqual(
    ranges.map((range) => range.byteLength),
    [0, 0],
    'detached',
  )
  assert.equal(buffer.getMappedRange().byteLength, 8, 'unmapped, its store whole again')
})
