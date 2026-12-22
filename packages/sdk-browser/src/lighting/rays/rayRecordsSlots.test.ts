// The actors of a world take the packing's slots in turn (`../../geometry/dag/pack/packSlots.ts`):
// the records of a slot are those of the actor in it, and none of one that left it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SLOT_CLUSTERS } from '../../geometry/dag/pack/packSlots.ts'
import { recordsRuntime, recordTables } from './rayRecords.fixture.ts'
import { createRayRecords, RECORD_DRAWABLE } from './rayRecords.ts'
import { RECORD_WORDS, type RecordWords } from './recordWords.ts'

/** Whether every word of the records from `first` on is zero. */
const zeroPast = (words: RecordWords, first: number) => {
  for (let k = first * RECORD_WORDS; k < words.count * RECORD_WORDS; k++)
    if (words.word(Math.floor(k / RECORD_WORDS), k % RECORD_WORDS) !== 0) return false
  return true
}

/** A root of one page then actors of `counts` pages, over the packing's `count` slots, all empty; the
 *  pages in the pool, by their packed rank; and `leave` and `take`, a slot moved. */
function slotted(counts: readonly number[], count: number, material: object) {
  const links = [1, ...counts].map((pageCount, w, all) => ({
      ...{ pageCount, pageBase: all.slice(0, w).reduce((sum, n) => sum + n, 0) },
    })),
    pages = links.reduce((sum, { pageCount }) => sum + pageCount, 0),
    recs = Array.from({ length: pages }, (_, page) => ({
      ...{ url: `${page}`, depthLayer: 0, attributes: {}, material },
      geometryPage: { url: `${page}`, vertexCount: 4, indexCount: 6, flags: 0, bytes: 64 },
    })),
    inPool = new Map(recs.map(({ url }, page) => [url, 1000 + page])),
    shares: number[] = [0, ...new Array<number>(count).fill(-1)]
  const tables = recordTables(
    links,
    shares,
    { record: links.map(() => 0), info: links.map((_, w) => (w ? 0x80000000 : 0)) },
    1 + count * SLOT_CLUSTERS,
  )
  const blocks = [{ at: 0, count, firstShare: 1, infoBase: 1 }],
    slots = { blocks, count, revision: 0, takes: new Uint32Array(count) }
  Object.assign(tables, { slots, shares })
  const records = createRayRecords(
    recordsRuntime(
      recs,
      inPool,
      links.map(({ pageBase }) => pageBase),
    ),
  )
  return {
    ...{ records, inPool, links },
    sync: () => records.sync(tables),
    leave(at: number) {
      tables.infoShift[shares[1 + at]] = 0x80000000
      shares[1 + at] = -1
      slots.revision++
    },
    take(at: number, w: number) {
      tables.infoShift[w] = (1 + at * SLOT_CLUSTERS - links[w].pageBase) >>> 0
      shares[1 + at] = w
      slots.takes[at]++
      slots.revision++
    },
    /** The packing takes as many slots again, behind a share it was given since. */
    grow() {
      const at = slots.count,
        infoBase = tables.infoCount
      blocks.push({ at, count, firstShare: shares.length, infoBase })
      for (let k = 0; k < count; k++) shares.push(-1)
      slots.takes = Uint32Array.from({ length: at + count }, (_, k) => slots.takes[k] ?? 0)
      slots.count += count
      Object.assign(tables, { infoCount: infoBase + count * SLOT_CLUSTERS })
      return infoBase
    },
    /** Actor `w` takes slot 0 of the last block. */
    takeLast(w: number) {
      const { at, firstShare, infoBase } = blocks.at(-1)!
      tables.infoShift[w] = (infoBase - links[w].pageBase) >>> 0
      shares[firstShare] = w
      slots.takes[at]++
      slots.revision++
    },
    slotOf: (record: number) => records.words.word(record, 0) - 1,
  }
}
const plain = { version: 0, lineWidth: 0 }

test('the records of a slot follow the actor that takes it', () => {
  const { records, inPool, sync, take, leave, slotOf } = slotted([1, 1], 1, plain)
  assert.equal(sync(), true)
  assert.deepEqual([slotOf(0), slotOf(1)], [1000, -1], 'an empty slot')
  records.takeDirty()
  take(0, 1)
  assert.equal(sync(), false, 'nothing else written again')
  assert.equal(slotOf(1), 1001)
  assert.deepEqual([...records.takeDirty()], [1])
  leave(0)
  take(0, 2)
  sync()
  assert.equal(slotOf(1), 1002, 'another in its place')
  // The one that left moves in the pool: no record of the slot is its own.
  inPool.set('1', 1500)
  records.moved(1)
  assert.equal(slotOf(1), 1002)
  leave(0)
  sync()
  assert.ok(zeroPast(records.words, 1))
  assert.equal(slotOf(0), 1000)
  records.dispose()
})

test('an actor come back to its slot between two syncs is read again', () => {
  const { records, inPool, sync, take, leave, slotOf } = slotted([1], 1, plain)
  take(0, 1)
  sync()
  leave(0)
  // Its page leaves the pool while no record of it is followed.
  inPool.delete('1')
  records.moved(1)
  take(0, 1)
  sync()
  assert.equal(slotOf(1), -1)
  assert.equal(records.words.word(1, 1) & RECORD_DRAWABLE, 0, 'no ray tests it')
  records.dispose()
})

test('an actor of two slots keeps its records whole over those of the one that left the second', () => {
  const line = { version: 0, lineWidth: 2 }
  const { records, sync, take, leave, slotOf } = slotted([1, SLOT_CLUSTERS + 1], 2, line)
  take(1, 1)
  sync()
  assert.equal(slotOf(1 + SLOT_CLUSTERS), 1001)
  leave(1)
  take(0, 2)
  sync()
  for (let p = 0; p <= SLOT_CLUSTERS; p++) assert.equal(slotOf(1 + p), 1002 + p)
  leave(0)
  sync()
  assert.ok(zeroPast(records.words, 1))
  records.dispose()
})

test('an actor that leaves costs its own clusters, however many records its surface has', () => {
  const line = { version: 0, lineWidth: 2 },
    { records, sync, take, leave } = slotted(new Array(50).fill(1), 50, line)
  for (let at = 0; at < 50; at++) take(at, 1 + at)
  sync()
  leave(7)
  // What the others' ranks cost, copied into a list of those kept.
  let copied = 0
  const { push } = Array.prototype
  Array.prototype.push = function (this: unknown[], ...values) {
    copied += values.length
    return push.apply(this, values)
  }
  try {
    sync()
  } finally {
    Array.prototype.push = push
  }
  assert.ok(copied <= 2, `${copied} copied`)
  records.dispose()
})

test('a packing that takes more slots writes no record again; theirs are empty, then their actor’s', () => {
  const { records, sync, take, grow, takeLast, slotOf } = slotted([1, 1], 1, plain)
  take(0, 1)
  sync()
  records.takeDirty()
  const first = grow()
  assert.equal(sync(), false, 'the table stands')
  assert.deepEqual([...records.takeDirty()], [], 'none written again')
  assert.deepEqual([slotOf(0), slotOf(1), slotOf(first)], [1000, 1001, -1])
  takeLast(2)
  sync()
  assert.equal(slotOf(first), 1002)
  assert.deepEqual([...records.takeDirty()], [first])
  records.dispose()
})
