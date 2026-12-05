// What a capture saw lands on the CPU once its read-back is mapped (`landSeen`): its sight handed
// on, a read-back a later one superseded or one of a capture let go ignored, and the layer's small
// buffer unmapped and free for the next in every case — landed, ignored or refused, a refused one
// handing on no sight, so the capture's reach stands in.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { landSeen, type SeenReads } from './seenRead.ts'
import { SEEN_SIDE, type Seen } from './seen.ts'
import type { CaptureHeld } from './schedule.ts'

installGpuGlobals()

const BLOCKS = 6 * SEEN_SIDE * SEEN_SIDE

/** A buffer whose mapping lands when the test says, or is refused; its unmaps counted. */
function mappable(fill = 5) {
  let land: () => void = () => {},
    refuse: () => void = () => {}
  const buffer = {
    unmapped: 0,
    mapAsync: () =>
      new Promise<void>((done, fail) => {
        land = done
        refuse = () => fail(new Error('lost'))
      }),
    getMappedRange: () => new Float32Array(BLOCKS).fill(fill).buffer,
    unmap() {
      buffer.unmapped++
    },
  }
  return { buffer, land: () => land(), refuse: () => refuse() }
}

const settled = () => new Promise((done) => setImmediate(done))
const heldAt = () => ({ seenAsked: 0 }) as CaptureHeld
const reads = (): SeenReads => ({ buffers: new Map(), mapping: new Set() })

test('a read-back that lands hands the capture its sight, the buffer freed', async () => {
  const at = heldAt(),
    r = reads(),
    { buffer, land } = mappable()
  const told: Array<Seen | undefined> = []
  landSeen(
    buffer as unknown as GPUBuffer,
    2,
    r,
    at,
    [1, 2, 3],
    () => true,
    (seen) => told.push(seen),
  )
  assert.ok(r.mapping.has(2), 'the layer’s buffer busy')
  land()
  await settled()
  assert.equal(told.length, 1)
  assert.deepEqual(told[0]!.eye, [1, 2, 3])
  assert.equal(told[0]!.far[0], 5)
  assert.equal(buffer.unmapped, 1)
  assert.equal(r.mapping.has(2), false)
})

test('a read-back superseded, or of a capture let go, is ignored; a refused one frees its buffer too', async () => {
  const at = heldAt(),
    r = reads()
  const told: Array<Seen | undefined> = []
  const first = mappable(1),
    second = mappable(2)
  landSeen(
    first.buffer as unknown as GPUBuffer,
    0,
    r,
    at,
    [0, 0, 0],
    () => true,
    (s) => told.push(s),
  )
  landSeen(
    second.buffer as unknown as GPUBuffer,
    1,
    r,
    at,
    [0, 0, 0],
    () => true,
    (s) => told.push(s),
  )
  first.land()
  await settled()
  assert.equal(told.length, 0, 'superseded')
  assert.equal(first.buffer.unmapped, 1)
  second.land()
  await settled()
  assert.equal(told.length, 1)
  const gone = mappable()
  landSeen(
    gone.buffer as unknown as GPUBuffer,
    0,
    r,
    at,
    [0, 0, 0],
    () => false,
    (s) => told.push(s),
  )
  gone.land()
  await settled()
  assert.equal(told.length, 1, 'let go')
  assert.equal(gone.buffer.unmapped, 1)
  const refused = mappable()
  landSeen(
    refused.buffer as unknown as GPUBuffer,
    3,
    r,
    at,
    [0, 0, 0],
    () => true,
    (s) => told.push(s),
  )
  refused.refuse()
  await settled()
  assert.deepEqual(told.slice(1), [undefined], 'refused: no sight, its reach stands in')
  assert.equal(r.mapping.size, 0, 'every layer free')
})
