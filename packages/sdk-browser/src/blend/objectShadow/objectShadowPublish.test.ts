// The records of the translucent surfaces' own shadow (`objectShadowSelf.ts`): one per (subject, material) pair however many there are, the item table naming each
// by its first texel, and, in the packed read, the subject's rectangle copied once into the table's atlas rows.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import {
  OBJECT_SHADOW_PACKED_LAYER_ROWS,
  OBJECT_SHADOW_PACKED_WIDTH as WIDTH,
  OBJECT_SHADOW_RECORD_TEXELS,
  OBJECT_SHADOW_RECORD_WORDS,
} from '../../gpu/core/objectShadowRead.ts'
import { publishObjectShadowRead, releaseObjectShadowRead } from './objectShadowSelf.ts'
import { packedTableSize } from './objectShadowTable.ts'
import { PROFILES, adopt, input, setup } from './objectShadowPublish.fixture.ts'

installGpuGlobals()

test('there is a record for every pair of the frame, past any former cap, and every item names its own', async () => {
  const s = setup('texture', 1)
  // 300 items of one caster, each a material of its own.
  const count = 300
  const items = input(count, (i) => i)
  items.casting.fill(1)
  items.materialWords = new Float32Array(count * 12)
  await adopt(s, items)
  assert.ok(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, items))
  const { words, rows } = s.written[0]!
  // The item table takes the first row; the records follow it, a texel run each.
  const recordsAt = WIDTH * 4
  assert.equal(rows, 1 + Math.ceil((count * OBJECT_SHADOW_RECORD_TEXELS) / WIDTH))
  const first = new Set<number>()
  for (let i = 0; i < count; i++) {
    const named = words[i]! - 1
    assert.equal(named, WIDTH + i * OBJECT_SHADOW_RECORD_TEXELS)
    first.add(named)
  }
  assert.equal(first.size, count)
  // The last record is written: its place word names the atlas corner.
  const last = recordsAt + (count - 1) * OBJECT_SHADOW_RECORD_WORDS
  assert.equal(words[last + 42], 3)
  assert.equal(words[last + 43], 5)
  releaseObjectShadowRead({})
})

test('the packed read copies a subject’s rectangle once, whatever its records, into rows after the records', async () => {
  const s = setup('packed', 1)
  const items = input(2, (i) => i)
  items.casting.fill(1)
  await adopt(s, items)
  assert.ok(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, items))
  const { words } = s.written[0]!
  // Two layers of the rectangle, each out to the staging buffer and in to the table, once for the two records.
  assert.equal(s.copies.length, 4)
  // The records name the same copy: the row after the item and record rows, then the height of the plane.
  const at = (r: number) => WIDTH * 4 + r * OBJECT_SHADOW_RECORD_WORDS + 44
  assert.equal(words[at(0)], 2)
  assert.equal(words[at(1)], 2)
  // Each plane goes through the start of the staging buffer, one after the other.
  assert.deepEqual(s.copies, ['out 0', 'in 2', 'out 0', `in ${2 + 8}`])
  releaseObjectShadowRead({})
})

test('the table is rewritten only where it moved, and grows with the frame', async () => {
  const s = setup('texture', 1)
  const items = input(2, () => 0)
  items.casting.fill(1)
  await adopt(s, items)
  publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, items)
  publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, items)
  assert.equal(s.written.length, 1, 'a still frame writes nothing')
  assert.equal(s.created.length, 1)
  releaseObjectShadowRead({})
})

test('the folded read keeps a header row first, the records after it, then the profiles, and the atlas rectangles last', async () => {
  const s = setup('folded', 1)
  // Two slices of 16 texels a side: a row is 32 bytes, held in a row of 256 bytes.
  const rt = s.rt as unknown as { lights: unknown }
  rt.lights = {
    lightProfile: {
      atlas: { figures: () => ({ texture: PROFILES, side: 16, slices: 2, writes: 1 }) },
    },
  }
  const items = input(2, (i) => i)
  items.casting.fill(1)
  await adopt(s, items)
  assert.ok(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, items))
  // The items go up below the header row, the records past the profiles, then the header texel.
  const header = s.written[2]!.words
  // The profiles' bytes at row 1 + 1 (header, item row; none of the records moves them): 2 * 16 * 256 bytes, less than a row of the table, so one partial copy; the records and the atlas rectangles (2 planes of 8 rows) after them.
  assert.deepEqual([...header], [2, 16, 128, 2, 0, 0, 0, 0])
  // The two planes of the rectangle out and in, then the profiles through a buffer.
  assert.deepEqual(s.copies.slice(-2), ['out 0', 'in 2'])
  assert.deepEqual(s.copies.slice(0, 2), ['out 0', 'in 4'])
  // The profiles are copied once: a second image with the same atlas copies the rectangle only.
  s.copies.length = 0
  publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, items)
  assert.equal(s.copies.length, 4)
  releaseObjectShadowRead({})
})

test('a rectangle wider than the table is cut into blocks, and a table past a layer goes on in the next', async () => {
  const s = setup('packed', 1)
  const frame = s.frame as unknown as {
    subjects: { projection: { resolutionX: number; resolutionY: number } }[]
  }
  // 2 * WIDTH + 100 texels across, two blocks of columns each with its two planes; a copy of rows is cut where a layer of the table ends.
  Object.assign(frame.subjects[0]!.projection, { resolutionX: 2 * WIDTH * 2 + 96, resolutionY: 1 })
  const items = input(1, () => 0)
  items.casting.fill(1)
  await adopt(s, items)
  assert.ok(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, items))
  // Three blocks (2 * WIDTH texels each, the last the rest), each two planes out and in.
  assert.equal(s.copies.length, 3 * 2 * 2)
  releaseObjectShadowRead({})
})

test('the table is sized to the rows, in whole layers past one, within the device’s layers', () => {
  assert.deepEqual(packedTableSize(10, 0, 256), { size: [WIDTH, 10, 1], rows: 10 })
  assert.deepEqual(packedTableSize(10, 100, 256), { size: [WIDTH, 150, 1], rows: 150 })
  assert.deepEqual(packedTableSize(5000, 0, 256), {
    size: [WIDTH, OBJECT_SHADOW_PACKED_LAYER_ROWS, 2],
    rows: 2 * OBJECT_SHADOW_PACKED_LAYER_ROWS,
  })
  assert.equal(packedTableSize(5000, 0, 1).size[2], 1)
})

test('the rectangles lie side by side along a shelf of the table, not one row run each', async () => {
  const s = setup('packed', 2)
  const items = input(2, () => 0)
  await adopt(s, items)
  assert.ok(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, items))
  const { words } = s.written[0]!
  const at = (r: number, w: number) => WIDTH * 4 + r * OBJECT_SHADOW_RECORD_WORDS + w
  // Both start at the same row, the second 5 texels across (10 texels of the atlas, two to a texel).
  assert.equal(words[at(1, 44)], words[at(0, 44)])
  assert.equal(words[at(0, 45)], 0)
  assert.equal(words[at(1, 45)], 5)
  // The table holds one rectangle's rows (2 planes of 8), not two, and room for a third more (#1576).
  assert.equal(s.created[0]!.size[1], Math.ceil((1 + 1 + 16) / 0.75))
  releaseObjectShadowRead({})
})

test('a rectangle goes through the staging buffer in bands that fit the device’s buffer size', async () => {
  const s = setup('packed', 1, { maxBufferSize: 1024 })
  const items = input(1, () => 0)
  await adopt(s, items)
  assert.ok(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, items))
  // 256 bytes a row, 4 rows a band: 2 planes of 8 rows are 2 bands each, out and in.
  assert.equal(s.copies.length, 2 * 2 * 2)
  releaseObjectShadowRead({})
})

test('the atlas rectangles are not copied again when the depth pass drew nothing new', async () => {
  const s = setup('packed', 1)
  const items = input(1, () => 0)
  await adopt(s, items)
  assert.ok(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, items))
  s.copies.length = 0
  assert.ok(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, items, false))
  assert.equal(s.copies.length, 0)
  assert.ok(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, items, true))
  assert.equal(s.copies.length, 4)
  releaseObjectShadowRead({})
})
