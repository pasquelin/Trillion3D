// The ring the late readbacks share (`readbackRing.ts`): a buffer a frame, none while
// all are in flight, read in place once mapped, and a copy never submitted taken over.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { FakeBuffer } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { createReadbackRing, ReadbackRefused, watchRingGrowth } from './readbackRing.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

test('a buffer maps after its submit, is read in place and returns to the ring', async () => {
  const { device, buffers } = fakeDevice()
  // Each read: the range handed, and its first bytes as the read saw them.
  const seen: [range: ArrayBuffer, bytes: number[]][] = []
  const ring = createReadbackRing(
    device,
    { label: 'r', bytes: 16, count: 2 },
    (m) => void seen.push([m, [...new Uint8Array(m, 0, 4)]]),
  )
  const a = ring.take()!
  ;(a as unknown as FakeBuffer).data.set([1, 2, 3, 4])
  ring.submitted()
  const b = ring.take()!
  ;(b as unknown as FakeBuffer).data.set([5, 6, 7, 8])
  ring.submitted()
  assert.notEqual(a, b)
  assert.equal(ring.take(), undefined, 'both in flight: nothing this frame')
  await turns(1)
  assert.deepEqual(
    seen.map(([, bytes]) => bytes),
    [
      [1, 2, 3, 4],
      [5, 6, 7, 8],
    ],
    "each read sees its own buffer's bytes, in the order submitted",
  )
  assert.deepEqual(
    seen.map(([range]) => range.byteLength),
    [0, 0],
    'read in place: the mapped range itself, detached at unmap, never a copy the ring kept',
  )
  assert.ok(ring.take(), 'a mapped buffer is free again')
  assert.equal(buffers.length, 2, 'two buffers made in all')
})

test('a copy whose frame was never submitted is taken over, not leaked', () => {
  const { device, buffers } = fakeDevice()
  const ring = createReadbackRing(device, { label: 'r', bytes: 4, count: 2, eager: true }, () => {})
  assert.equal(buffers.length, 2, 'eager: made at once')
  const first = ring.take()
  assert.equal(ring.take(), first)
  ring.destroy()
})

test('a read that throws still returns its buffer to the ring', async () => {
  const { device, buffers } = fakeDevice()
  let reads = 0
  const ring = createReadbackRing(device, { label: 'r', bytes: 4, count: 1 }, () => {
    reads++
    throw new Error('read failed')
  })
  const thrown: unknown[] = []
  let map: (() => Promise<void>) | undefined
  for (let k = 0; k < 3; k++) {
    const buffer = ring.take()
    assert.ok(buffer, `frame ${k}: the single buffer is free again`)
    // Mapped as the device maps it, then its mapping settled synchronously, the callback's
    // exception kept for the assertion.
    map ??= buffer.mapAsync.bind(buffer, GPUMapMode.READ)
    await map()
    ;(buffer as unknown as { mapAsync(): unknown }).mapAsync = () => ({
      then(ok: () => void) {
        try {
          ok()
        } catch (error) {
          thrown.push(error)
        }
      },
    })
    ring.submitted()
  }
  assert.equal(reads, 3)
  assert.equal(thrown.length, 3)
  assert.equal(buffers.length, 1)
})

test('a take that asks more than a free buffer holds makes it again at its size', async () => {
  const { device, buffers, destroyed } = fakeDevice()
  const ring = createReadbackRing(
    device,
    { label: 'r', bytes: 16, count: 1, eager: true },
    () => {},
  )
  const small = ring.take()!
  ring.submitted()
  await turns(1)
  const large = ring.take(0, 64)!
  assert.notEqual(large, small)
  assert.equal(large.size, 64)
  assert.ok(destroyed.includes(small), 'the outgrown buffer is destroyed')
  assert.equal(ring.bytes, 64, 'the ring holds the large one alone')
  ring.dropped()
  assert.equal(ring.take(0, 32), large, 'a buffer large enough is kept')
  assert.equal(buffers.length, 2)
})

test('a chained ring maps each copy in its caller’s chain, in order; a refusal by name', async () => {
  const { device } = fakeDevice()
  const seen: number[] = []
  let chain: Promise<unknown> = Promise.resolve()
  const errors: unknown[] = []
  const ring = createReadbackRing<number>(
    device,
    {
      label: 'r',
      bytes: 8,
      count: 2,
      chain: (read) => void (chain = chain.then(read).catch((error) => errors.push(error))),
    },
    (_mapped, _staging, tag) => seen.push(tag),
  )
  const a = ring.take(1)!,
    b = ring.take(2)!
  assert.notEqual(a, b, 'two copies in flight never share a buffer')
  assert.equal(ring.take(3), undefined)
  assert.equal(ring.held(), 2)
  ring.submitted(b)
  ring.dropped(a)
  assert.equal(ring.held(), 1, 'the dropped copy is free again, never read')
  const c = ring.take(3)!
  ;(c as unknown as { mapAsync(): Promise<void> }).mapAsync = () =>
    Promise.reject(new Error('lost'))
  ring.submitted(c)
  await chain
  await turns(1)
  assert.deepEqual(seen, [2], 'read in the order submitted, the refused one read never')
  assert.ok(errors[0] instanceof ReadbackRefused)
  assert.equal(ring.held(), 0, 'every buffer back')
})

test('a chained ring that maps only the range a read needs reads that range, the buffer held larger; a larger take meanwhile remakes a free buffer, never the one in flight', async () => {
  const { device, buffers, destroyed } = fakeDevice()
  const seen: number[] = []
  let chain: Promise<unknown> = Promise.resolve()
  const ring = createReadbackRing<{ used: number }>(
    device,
    {
      label: 'r',
      bytes: 64,
      count: 2,
      chain: (read) => void (chain = chain.then(read)),
      used: (tag) => tag.used,
    },
    (_mapped, _buffer, tag) => void seen.push(tag.used),
  )
  const a = ring.take({ used: 16 })!
  ring.submitted(a)
  // The first read is in flight in its chain; a take of a larger size is made on the other buffer.
  const b = ring.take({ used: 8 }, 128)!
  assert.notEqual(a, b)
  ring.submitted(b)
  await chain
  await turns(1)
  assert.deepEqual(
    seen,
    [16, 8],
    'both read, each over its own mapped range (a read of the whole buffer is an `OperationError` on the device)',
  )
  assert.equal(
    destroyed.includes(buffers[0] as never),
    false,
    'the buffer that was in flight is not destroyed',
  )
})

test('the buffers a ring made while a reference capture drew are let go at its release, where free, else as their reads come home; those it held before stay, and a ring left alone keeps its burst', async () => {
  const { device, buffers, destroyed } = fakeDevice()
  const ring = createReadbackRing(device, { label: 'r', bytes: 16, count: 4 }, () => {})
  const frame = () => void (ring.take() && ring.submitted())
  frame()
  await turns(1)
  const release = watchRingGrowth(device)
  // The samples drawn back to back: three in flight at once, two of them made for it.
  for (let sample = 0; sample < 3; sample++) frame()
  await turns(1)
  frame()
  assert.deepEqual([buffers.length, ring.bytes], [3, 48], 'the ring grew, one in flight')
  release()
  assert.equal(ring.bytes, 32, 'a free one made for it let go at once')
  await turns(1)
  assert.deepEqual([ring.bytes, destroyed.length], [16, 2], 'the one in flight as it came home')
  for (let burst = 0; burst < 3; burst++) frame()
  await turns(1)
  assert.equal(ring.bytes, 48, 'a burst outside a capture is kept, as ever')
  assert.equal(destroyed.length, 2)
})

test('an eager ring made while a capture draws keeps what it made at its release', async () => {
  const { device } = fakeDevice()
  const release = watchRingGrowth(device)
  const ring = createReadbackRing(
    device,
    { label: 'r', bytes: 16, count: 2, eager: true },
    () => {},
  )
  if (ring.take()) ring.submitted()
  await turns(1)
  release()
  assert.equal(ring.bytes, 32)
})

/** A ring of `count` 16-byte buffers that has read one frame, then a reference capture begun: what
 *  it held before, and `release`, the capture's end. */
async function capturedRing(count: number) {
  const { device, destroyed } = fakeDevice()
  const ring = createReadbackRing(device, { label: 'r', bytes: 16, count }, () => {})
  const frame = (bytes?: number) => void (ring.take(undefined, bytes) && ring.submitted())
  frame()
  await turns(1)
  return { ring, frame, held: ring.bytes, release: watchRingGrowth(device), destroyed }
}

test('a held buffer too small for a take while a reference capture draws is put back at its release, the larger one made for it let go: the ring holds what it held', async () => {
  const { ring, frame, held, release, destroyed } = await capturedRing(2)
  // The capture's larger image asks a larger read: the free buffer is too small for it.
  frame(64)
  await turns(1)
  assert.equal(ring.bytes, 64, 'the larger buffer in its place while the capture draws')
  release()
  assert.deepEqual(
    [ring.bytes, destroyed.length],
    [held, 1],
    'the one held put back, the larger let go',
  )
  frame()
  await turns(1)
  assert.equal(ring.bytes, held, 'the buffer put back serves the next take')
})

test('a buffer made during a reference capture and then too small for a later take of it is destroyed, never set aside: the ring holds at its release what it held before', async () => {
  const { ring, frame, held, release, destroyed } = await capturedRing(1)
  frame(64)
  await turns(1)
  // The buffer made for the 64-byte take is outgrown by a larger take in the same capture.
  frame(128)
  await turns(1)
  assert.equal(ring.bytes, 128)
  release()
  assert.deepEqual(
    [ring.bytes, destroyed.length],
    [held, 2],
    'the one held put back alone, both made for the capture destroyed',
  )
  frame()
  frame()
  assert.equal(ring.held(), 1, 'the ring holds its count, no extra buffer')
})
