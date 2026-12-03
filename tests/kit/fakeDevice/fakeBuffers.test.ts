// The kit's buffers map as a device maps them: a range asked of a mapping is those bytes alone, a
// write mapping's and a creation's reach the buffer at `unmap`, a read mapping's never, every range
// handed is detached at `unmap`, and what a device refuses — a range of a buffer not mapped, an
// offset no multiple of 8, a size no multiple of 4, a range over one handed — is refused. What a
// test plants before a mapping lands (`plant`) is what the mapping reads; what it lays in a query
// set (`stamp`) is what a resolve of the set writes, the slots it names alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { plant, stamp } from './fakeBuffers.ts'
import { fakeDevice } from './fakeDevice.ts'
import type { FakeBuffer, FakeTexture } from './fakeRecords.ts'
import { assertRefused } from '../gpuErrors.ts'

/** The bytes `buffer` holds, as the device's copies and kernels read them. */
const bytes = (buffer: GPUBuffer) => [...(buffer as unknown as FakeBuffer).data]

/** WebGPU's refusal of a mapping or a range. */
const REFUSED = { name: 'OperationError' }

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
  assert.throws(() => buffer.getMappedRange(0, 8), REFUSED, 'outside the map')
  new Uint8Array(range).fill(255)
  buffer.unmap()
  assert.deepEqual(bytes(buffer).slice(8, 12), [8, 9, 10, 11], 'a read mapping writes nothing')
})

test('a buffer mapped at its creation, or for writing, takes what its range was written at unmap', async () => {
  const { device } = fakeDevice()
  const usage = GPUBufferUsage.COPY_SRC
  const made = device.createBuffer({ size: 16, usage, mappedAtCreation: true })
  new Uint8Array(made.getMappedRange(8, 4)).set([1, 2, 3, 4])
  assert.deepEqual(bytes(made), new Array(16).fill(0), 'nothing reaches it while mapped')
  made.unmap()
  assert.deepEqual(bytes(made).slice(8, 12), [1, 2, 3, 4], 'the range where it was asked')
  assert.deepEqual(bytes(made).slice(0, 8), new Array(8).fill(0))
  const written = device.createBuffer({ size: 8, usage: usage | GPUBufferUsage.MAP_WRITE })
  await written.mapAsync(GPUMapMode.WRITE, 0, 4)
  new Uint8Array(written.getMappedRange(0, 4)).set([5, 6, 7, 8])
  written.unmap()
  assert.deepEqual(bytes(written), [5, 6, 7, 8, 0, 0, 0, 0])
})

test('every range a mapping handed is detached at unmap: a reader that kept one reads nothing', async () => {
  const { device } = fakeDevice()
  const buffer = device.createBuffer({ size: 16, usage: GPUBufferUsage.MAP_READ })
  await buffer.mapAsync(GPUMapMode.READ)
  const ranges = [buffer.getMappedRange(0, 8), buffer.getMappedRange(8, 8)]
  buffer.unmap()
  assert.deepEqual(
    ranges.map((range) => range.byteLength),
    [0, 0],
    'detached',
  )
  assert.throws(() => buffer.getMappedRange(), REFUSED, 'unmapped, it hands no range')
})

test('a mapping or a range a device refuses is refused: no multiple of 8 nor of 4, past it, over a range handed', async () => {
  const { device } = fakeDevice()
  const buffer = device.createBuffer({ size: 32, usage: GPUBufferUsage.MAP_READ })
  assert.throws(() => buffer.getMappedRange(), REFUSED, 'never mapped')
  await assert.rejects(buffer.mapAsync(GPUMapMode.READ, 4), REFUSED, 'an offset no multiple of 8')
  await assert.rejects(buffer.mapAsync(GPUMapMode.READ, 0, 6), REFUSED, 'a size no multiple of 4')
  await assert.rejects(buffer.mapAsync(GPUMapMode.READ, 16, 32), REFUSED, 'past the buffer')
  await buffer.mapAsync(GPUMapMode.READ)
  for (const [offset, size] of [
    [4, 4],
    [8, 6],
  ] as const)
    assert.throws(() => buffer.getMappedRange(offset, size), REFUSED, `${offset}+${size}`)
  buffer.getMappedRange(8, 8)
  assert.throws(() => buffer.getMappedRange(0, 16), REFUSED, 'over a range handed')
  assert.equal(buffer.getMappedRange(16, 16).byteLength, 16, 'beside it, taken')
})

test('a readback planted before its mapping lands is what the mapping reads, where it was laid', async () => {
  const { device } = fakeDevice()
  const buffer = device.createBuffer({ size: 32, usage: GPUBufferUsage.MAP_READ })
  const mapped = buffer.mapAsync(GPUMapMode.READ)
  plant(buffer, 8, [5n, 7n])
  plant(buffer, 24, Uint32Array.of(9))
  await mapped
  const read = buffer.getMappedRange()
  assert.deepEqual([...new BigUint64Array(read, 8, 2)], [5n, 7n], 'bigints as 64-bit words')
  assert.deepEqual([...new Uint32Array(read, 24, 2)], [9, 0], 'a typed array as its own bytes')
  assert.deepEqual(bytes(buffer).slice(0, 8), new Array(8).fill(0), 'nothing before its offset')
})

test('a resolve writes the slots a test laid in its query set, those it names alone at its offset; one past the set is refused', () => {
  const { device } = fakeDevice()
  const set = device.createQuerySet({ type: 'timestamp', count: 4 })
  const usage = GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC
  const destination = device.createBuffer({ size: 272, usage })
  const words = () => [...new BigUint64Array(Uint8Array.from(bytes(destination)).buffer)]
  stamp(set, 0, [1n, 2n, 3n, 4n])
  const encoder = device.createCommandEncoder()
  encoder.resolveQuerySet(set, 1, 2, destination, 256)
  device.queue.submit([encoder.finish()])
  assert.deepEqual(words().slice(32), [2n, 3n], 'its second and third slots, at byte 256')
  assert.deepEqual(words().slice(0, 32), new Array(32).fill(0n), 'nothing before byte 256')
  const past = device.createCommandEncoder()
  assertRefused(() => past.resolveQuerySet(set, 3, 2, destination, 0), /exceeds the 4 queries/)
  // A set none laid in writes nothing: its destination is what a test planted.
  plant(destination, 0, [9n])
  const unlaid = device.createQuerySet({ type: 'timestamp', count: 4 })
  const again = device.createCommandEncoder()
  again.resolveQuerySet(unlaid, 0, 4, destination, 0)
  device.queue.submit([again.finish()])
  assert.equal(words()[0], 9n, 'what the test planted')
})

test('a failing assert on a buffer or a texture prints its descriptor, never its bytes, words or views', () => {
  const { device } = fakeDevice()
  const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
  const [buffer, other] = [1, 2].map(() => device.createBuffer({ size: 1 << 20, usage }))
  const texture = device.createTexture({
    size: [512, 512],
    format: 'r32uint',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  })
  const texels = new Uint32Array(512 * 512)
  device.queue.writeTexture({ texture }, texels, { bytesPerRow: 2048 }, [512, 512])
  for (let view = 0; view < 1000; view++) texture.createView()
  /** A failing assert's message a few lines long: what it printed of either side is short. */
  const short = (error: Error) => error.message.length < 4096
  assert.throws(() => assert.equal(buffer, other), short, 'a buffer: its label and size')
  assert.throws(() => assert.equal(texture, buffer), short, 'a texture: its descriptor')
  const made = texture as unknown as FakeTexture
  assert.equal(made.words?.length, 512 * 512, 'its words read as before')
  assert.equal(made.views.length, 1000, 'its views read as before')
  assert.equal((buffer as unknown as FakeBuffer).data.length, 1 << 20, 'its bytes read as before')
})
