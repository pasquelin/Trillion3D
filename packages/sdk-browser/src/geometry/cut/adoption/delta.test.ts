import test from 'node:test'
import assert from 'node:assert/strict'
import type { PageRec } from '../../selection/types.ts'
import { createCutDelta } from './delta.ts'
import { createRankList } from './copyRanks.ts'

const pageOf = (id: number, url = `p${id}`) => ({ id, url, level: 0 }) as unknown as PageRec
const listOf = (delta: { entered: Int32Array; enteredCount: number }) => [
  ...delta.entered.subarray(0, delta.enteredCount),
]
const goneOf = (delta: { exited: Int32Array; exitedCount: number }) => [
  ...delta.exited.subarray(0, delta.exitedCount),
]

test('a cut delta enters every page of the first cut it is given', () => {
  const packed = [0, 1, 2, 3].map((id) => pageOf(id))
  const pages: PageRec[] = []
  const delta = createCutDelta(packed, pages)
  delta.apply([2, 0, 1])
  assert.deepEqual(listOf(delta).sort(), [0, 1, 2])
  assert.deepEqual(goneOf(delta), [])
  // The records follow the order the readback published, which the page budget ranks in.
  assert.deepEqual(
    pages.map((page) => page.id),
    [2, 0, 1],
  )
  assert.equal(delta.count, 3)
})

test('the packed ranks stand beside the records, rank by rank, whichever writer and whatever is held', () => {
  const packed = [0, 1, 2, 3].map((id) => pageOf(id))
  const pages: PageRec[] = [],
    ranks = createRankList()
  const delta = createCutDelta(packed, pages, ranks)
  const ranksOf = () => [...ranks.ids.subarray(0, ranks.count)]
  // The bootstrap cover by its records, then a first readback asking the same cover: held, and the
  // ranks are still the cover's.
  delta.adoptRecords([packed[2], packed[0]], (rec) => packed.indexOf(rec))
  delta.apply([2, 0])
  assert.equal(delta.changed, false)
  assert.deepEqual(ranksOf(), [2, 0])
  assert.equal(pages.length, ranks.count)
  delta.apply([3, 1, 0])
  delta.apply([1])
  assert.deepEqual(ranksOf(), [1], 'no stale tail of the longer cut')
  assert.deepEqual(
    pages.map((page) => page.id),
    [1],
  )
})

test('two identical images process no page at all', () => {
  const packed = [0, 1, 2].map((id) => pageOf(id))
  const pages: PageRec[] = []
  const delta = createCutDelta(packed, pages)
  delta.apply([0, 1, 2])
  delta.apply([0, 1, 2])
  assert.deepEqual(listOf(delta), [])
  assert.deepEqual(goneOf(delta), [])
  assert.equal(delta.count, 3)
  delta.hold()
  assert.deepEqual(listOf(delta), [])
  assert.deepEqual(goneOf(delta), [])
  assert.equal(pages.length, 3)
})

test('a moved cut names only what entered and what left', () => {
  const packed = [0, 1, 2, 3, 4].map((id) => pageOf(id))
  const pages: PageRec[] = []
  const delta = createCutDelta(packed, pages)
  delta.apply([0, 1, 2])
  delta.apply([1, 2, 3, 4])
  assert.deepEqual(listOf(delta).sort(), [3, 4])
  assert.deepEqual(goneOf(delta), [0])
  assert.deepEqual(
    pages.map((page) => page.id),
    [1, 2, 3, 4],
  )
})

test('an unknown or repeated page id never enters the cut', () => {
  const packed = [pageOf(0), undefined as unknown as PageRec, pageOf(2)]
  const pages: PageRec[] = []
  const delta = createCutDelta(packed, pages)
  delta.apply([0, 1, 2, 2, 99, -1])
  assert.deepEqual(listOf(delta).sort(), [0, 2])
  assert.equal(pages.length, 2)
})

test('an empty cut exits everything that was held, and the next one re-enters everything', () => {
  const packed = [0, 1].map((id) => pageOf(id))
  const pages: PageRec[] = []
  const delta = createCutDelta(packed, pages)
  delta.apply([0, 1])
  delta.apply([])
  assert.equal(delta.count, 0)
  assert.equal(delta.exitedCount, 2)
  assert.equal(pages.length, 0)
  delta.apply([0, 1])
  assert.deepEqual(listOf(delta).sort(), [0, 1])
  assert.equal(delta.enteredCount, 2)
})

test('a cut held image after image allocates nothing', () => {
  const packed = Array.from({ length: 64 }, (_, id) => pageOf(id))
  const pages: PageRec[] = []
  const delta = createCutDelta(packed, pages)
  const ids = packed.map((page) => page.id)
  delta.apply(ids)
  const { entered, exited } = delta
  const capacity = pages.length
  for (let frame = 0; frame < 200; frame++) {
    delta.apply(ids)
    delta.hold()
  }
  // The difference lists and the record array are the ones the first image used.
  assert.equal(delta.entered, entered)
  assert.equal(delta.exited, exited)
  assert.equal(pages.length, capacity)
  assert.equal(delta.enteredCount, 0)
  assert.equal(delta.exitedCount, 0)
})

test('the published sequence decides the flag: same order no, same set in another order yes', () => {
  const packed = [0, 1, 2, 3].map((id) => pageOf(id))
  const pages: PageRec[] = []
  const delta = createCutDelta(packed, pages)
  delta.apply([0, 1, 2])
  assert.equal(delta.changed, true, 'the first shown list changes everything')
  delta.apply([0, 1, 2])
  assert.equal(delta.changed, false, 'the same sequence changes nothing')
  delta.hold()
  assert.equal(delta.changed, false, 'a held shown list changes nothing either')
  // Same set, other order: `pages` is rewritten at other ranks, so the sequence has changed.
  delta.apply([2, 1, 0])
  assert.equal(delta.changed, true)
  assert.deepEqual(listOf(delta), [])
  assert.deepEqual(goneOf(delta), [])
  delta.apply([2, 1, 0])
  assert.equal(delta.changed, false)
  // A rejected identifier still counts in the published sequence: it is compared as-is.
  delta.apply([2, 1, 0, 99])
  assert.equal(delta.changed, true)
  assert.equal(
    pages.map((page) => page.id).join(),
    '2,1,0',
    'the sequence changed without the held pages moving',
  )
  delta.apply([])
  assert.equal(delta.changed, true, 'an empty cut is not the one that was held')
})

test('a list of ids alone lists every id once, its marks following the ids it holds', () => {
  const delta = createCutDelta(),
    far = 1e9
  delta.apply([far, 4, far, 2])
  assert.deepEqual(listOf(delta), [far, 4, 2], 'each id once, in list order')
  assert.deepEqual(Array.from(delta.ids).slice(0, delta.count), [far, 4, 2])
  delta.apply([2, 7])
  assert.deepEqual(listOf(delta), [7])
  assert.deepEqual(goneOf(delta), [far, 4], 'exits in the held order')
  assert.ok(delta.has(7) && !delta.has(far))
  assert.ok(delta.hostBytes < 1 << 12, `${delta.hostBytes} bytes for two ids held`)
})
