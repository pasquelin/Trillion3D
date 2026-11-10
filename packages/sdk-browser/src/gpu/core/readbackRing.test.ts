// The ring the late readbacks share (`readbackRing.ts`): a buffer a frame, none while
// all are in flight, read in place once mapped, and a copy never submitted taken over.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createReadbackRing, ReadbackRefused, SPARE_TAKES } from './readbackRing.ts'

const settled = () => new Promise((resolve) => setImmediate(resolve))

test('a buffer maps after its submit, is read in place and returns to the ring', async () => {
  const { device, buffers } = fakeDevice()
  const seen: ArrayBuffer[] = []
  const ring = createReadbackRing(device, { label: 'r', bytes: 16, count: 2 }, (m) => seen.push(m))
  const a = ring.take()!
  ring.submitted()
  const b = ring.take()!
  ring.submitted()
  assert.notEqual(a, b)
  assert.equal(ring.take(), undefined, 'both in flight: nothing this frame')
  await settled()
  assert.equal(seen.length, 2)
  assert.equal(seen[0], (a as unknown as { getMappedRange(): ArrayBuffer }).getMappedRange())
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

test('a read that throws still returns its buffer to the ring', () => {
  const { device, buffers } = fakeDevice()
  let reads = 0
  const ring = createReadbackRing(device, { label: 'r', bytes: 4, count: 1 }, () => {
    reads++
    throw new Error('read failed')
  })
  const thrown: unknown[] = []
  for (let k = 0; k < 3; k++) {
    const buffer = ring.take()
    assert.ok(buffer, `frame ${k}: the single buffer is free again`)
    // Settle the mapping synchronously and keep the callback's exception for the assertion.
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
  await settled()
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
  await settled()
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
  await settled()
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

/** A ring of four 16-byte buffers on a fake device, and `frames(takes)`: a frame taking `takes`
 *  buffers, each copy submitted, none read before the frame ends. */
function paced() {
  const { device, buffers, destroyed } = fakeDevice()
  const ring = createReadbackRing(device, { label: 'r', bytes: 16, count: 4 }, () => {})
  const frame = (takes: number) => {
    for (let k = 0; k < takes; k++) if (ring.take()) ring.submitted()
  }
  return { ring, frame, made: () => buffers.length, destroyed: () => destroyed.length }
}

test('a steady pace whose reads come home two at a time between two takes makes and destroys nothing once warm', async () => {
  const { frame, made, destroyed } = paced()
  // A frame takes one buffer; the reads come home every other frame, two at once.
  const pace = async (frames: number) => {
    for (let k = 0; k < frames; k++) {
      frame(1)
      if (k % 2) await settled()
    }
  }
  await pace(2 * SPARE_TAKES)
  const [before, gone] = [made(), destroyed()]
  await pace(3 * SPARE_TAKES)
  assert.deepEqual([made(), destroyed()], [before, gone])
})

test('a burst comes back to the buffers its pace takes once they were left free past SPARE_TAKES takes', async () => {
  const { ring, frame } = paced()
  frame(3)
  await settled()
  assert.equal(ring.bytes, 48, 'three, their reads home')
  for (let k = 0; k < SPARE_TAKES; k++) {
    frame(1)
    await settled()
  }
  assert.equal(ring.bytes, 48, 'the two left free, not yet past their takes')
  frame(1)
  assert.equal(ring.bytes, 16, 'past them: destroyed, the one the pace takes kept')
})

test('an eager ring keeps every buffer it made at once as their reads come home', async () => {
  const { device, buffers, destroyed } = fakeDevice()
  const ring = createReadbackRing(
    device,
    { label: 'r', bytes: 16, count: 3, eager: true },
    () => {},
  )
  for (let frame = 0; frame < 4; frame++) {
    if (ring.take()) ring.submitted()
    await settled()
  }
  assert.deepEqual([buffers.length, destroyed.length, ring.bytes], [3, 0, 48])
})
