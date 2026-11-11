// The retained ranks marked by the SDK module's kernel on integer tables in its arena (#1580) equal,
// bit for bit and in their order — held, entered, exited —, the TypeScript walk #1569 left (the
// oracle, `./hostRanks.fixture.ts`) and the walk on records before it, frame after frame: on
// generated catalogues (bundles installed after lower ones, records sharing their bundle's list or
// holding an equal copy, ranks whose records disagree, records without a rank or past the table),
// across a growth, a rank a growth takes out of the table, the pass's wrap and the module's memory
// grown between two frames; and on Emerald's recorded inputs through every transition. The kernel's
// frames are digested and the digest printed: a mutant of the kernel or of its host changes it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { sdkWasm } from '../../wasm/sdkWasm.fixture.ts'
import { LAST_PASS } from './hostRanks.ts'
import type { Ranked } from './rankClosures.ts'
import { createCutDelta } from '../cut/adoption/delta.ts'
import { lcgRandom } from '../../../../math/src/sequence/random.ts'
import { countedList as read } from '../../gpu/core/selection.fixture.ts'
import {
  bothRanks,
  countBundleReads,
  emeraldRanks,
  kernelRanks,
  type Listed,
  type PackedLists,
} from './hostRanks.fixture.ts'

const digest = createHash('sha256')
test.after(() => console.log(`retained ranks digest ${digest.digest('hex').slice(0, 16)}`))

/** The walk before the table, as it stood on develop: the first reference. */
function referenceRanks(count: number) {
  let capacity = count,
    pass = 1
  const passes = new Uint32Array(1 << 12),
    closed = new Uint32Array(1 << 12),
    marked: number[] = [],
    difference = createCutDelta()
  const markRank = (rank: number) => {
    if (rank < 0 || rank >= capacity || passes[rank] === pass) return
    passes[rank] = pass
    marked.push(rank)
  }
  const markList = (list: readonly Ranked[]) => {
    for (const rec of list) if (rec.requestIndex !== undefined) markRank(rec.requestIndex)
  }
  return {
    grow: (count: number) => void (capacity = Math.max(capacity, count)),
    frame(bootstrap: readonly Ranked[], shown: readonly Ranked[], cut: readonly Ranked[]): Listed {
      marked.length = 0
      pass++
      markList(bootstrap)
      markList(shown)
      markList(cut)
      for (const rec of cut) {
        const rank = rec.requestIndex,
          dependencies = rec.dependencies
        if (!dependencies?.length) continue
        if (rank !== undefined && rank >= 0 && rank < capacity) {
          if (closed[rank] === pass) continue
          closed[rank] = pass
        }
        markList(dependencies)
      }
      difference.apply(marked, marked.length)
      return {
        entered: read(difference.entered, difference.enteredCount),
        exited: read(difference.exited, difference.exitedCount),
        held: read(difference.ids, difference.count),
      }
    },
  }
}

/** The kernel's frame against the oracle's, the kernel's digested: the first frame that differs, or
 *  none. Every frame is digested, so a mutant's digest covers the frames past its first miss too. */
function compared(
  both: ReturnType<typeof bothRanks>,
  lists: PackedLists,
  reference?: { frame: ReturnType<typeof referenceRanks>['frame']; records: readonly Ranked[] },
) {
  const { oracle, kernel } = both.frame(lists)
  digest.update(JSON.stringify(kernel))
  if (!isDeepStrictEqual(kernel, oracle)) return { kernel, oracle }
  if (!reference) return undefined
  const of = (pages: readonly number[]) => pages.map((page) => reference.records[page])
  const walked = reference.frame(both.bootstrap, of(lists.shown), of(lists.cut))
  return isDeepStrictEqual(kernel, walked) ? undefined : { kernel, oracle: walked }
}

/** Bundles `first` to `first + count` into `byRank`: each installed after up to five lower ones —
 *  some without a rank —, one to three records each, sharing the bundle's list or holding an equal
 *  copy; now and then a rank whose second record names other bundles. Returns the records made. */
function bundles(next: () => number, first: number, count: number, byRank: Ranked[][]) {
  const made: Ranked[] = []
  const loose: Ranked = {}
  for (let rank = first; rank < first + count; rank++) {
    const lower = Array.from({ length: Math.floor(next() * Math.min(rank, 6)) }, () =>
      next() < 0.05 ? loose : byRank[Math.floor(next() * rank)][0],
    )
    const dependencies = next() < 0.15 ? undefined : lower
    const records = Array.from({ length: 1 + Math.floor(next() * 3) }, (_, copy) => ({
      requestIndex: rank,
      dependencies: copy === 0 || next() < 0.5 ? dependencies : dependencies?.slice(),
    }))
    if (rank > 1 && records.length > 1 && next() < 0.15) records[1].dependencies = [byRank[0][0]]
    byRank[rank] = records
    for (const rec of records) made.push(rec)
  }
  return made
}

/** A frame's lists over the first `pages` packed pages: runs of one page, as placements of one
 *  page come. */
function frameLists(next: () => number, pages: number): PackedLists {
  const list = (length: number) => {
    const out: number[] = []
    for (let i = 0, page = 0; i < length; i++) {
      if (next() < 0.4) page = Math.floor(next() * pages)
      out.push(page)
    }
    return out
  }
  return { shown: list(Math.floor(next() * 40)), cut: list(Math.floor(next() * 60)) }
}

/** A generated catalogue of 30 ranks, records without a rank and past the table among them. */
function generated(next: () => number) {
  const byRank: Ranked[][] = []
  const records = bundles(next, 0, 30, byRank)
  // Records the table does not hold: without a rank, past it — its bundles fixed once handed.
  records.push(
    { dependencies: [byRank[3][0]] },
    { requestIndex: 99, dependencies: records.slice() },
  )
  return { byRank, records, bootstrap: records.filter(() => next() < 0.1) }
}

for (const seed of [1, 7, 1569, 90210]) {
  test(`seed ${seed}: the kernel's ranks equal the walks', frame after frame, across a growth and memory grown`, () => {
    const next = lcgRandom(seed)
    const { byRank, records, bootstrap } = generated(next)
    const both = bothRanks(30, records, bootstrap),
      walk = referenceRanks(30)
    let lists = frameLists(next, records.length),
      miss: unknown
    for (let frame = 0; frame < 120 && !miss; frame++) {
      if (frame === 60) {
        const added = bundles(next, 30, 10, byRank)
        // A record joining a held rank with its bundles, another naming others: that rank leaves the table.
        added.push({ requestIndex: 4, dependencies: byRank[4][0].dependencies })
        added.push({ requestIndex: 5, dependencies: [byRank[29][0]] })
        both.grow(40, added)
        walk.grow(40)
      }
      // The module's memory grown between two frames: every view is fetched again.
      if (frame % 25 === 24) sdkWasm.memory.grow(1)
      // A frame in four keeps the lists it had: an empty delta.
      if (frame % 4) lists = frameLists(next, records.length)
      miss = compared(both, lists, { frame: walk.frame, records })
      if (miss) miss = { frame, ...miss }
    }
    both.kernel.release()
    assert.equal(miss, undefined)
  })
}

test('the pass wraps after its last stamp: both stamps zeroed, an old stamp never hides a rank', () => {
  const next = lcgRandom(4242)
  const { records, bootstrap } = generated(next)
  const both = bothRanks(30, records, bootstrap)
  let miss: unknown
  // Passes 1 to 3 stamp the ranks they mark; then the last stamps, the wrap, and 1 to 3 again: a
  // stamp left from the first ones would hide its rank, were the stamps not zeroed.
  for (let frame = 0; frame < 12 && !miss; frame++) {
    if (frame === 3) both.kernel.delta.lastPass = LAST_PASS - 2
    miss = compared(both, frameLists(next, records.length))
  }
  both.kernel.release()
  assert.equal(miss, undefined)
})

test('a rank a growth takes out of the table is closed from each page own bundles, a page laid out before included', () => {
  const root = { requestIndex: 0 },
    other = { requestIndex: 1 },
    leaf = { requestIndex: 2, dependencies: [root] }
  const both = bothRanks(3, [root, other, leaf], [])
  const frames: PackedLists[] = [{ shown: [], cut: [2] }]
  assert.equal(compared(both, frames[0]), undefined)
  // A record of rank 2 naming another bundle: rank 2 leaves the table, and its old page (2) is closed
  // from its own bundles — `root` — as the new one (3) is from its own — `other`.
  both.grow(3, [{ requestIndex: 2, dependencies: [other] }])
  for (const lists of [
    { shown: [], cut: [2, 3] },
    { shown: [], cut: [3, 2] },
    { shown: [1], cut: [2] },
  ])
    assert.equal(compared(both, lists), undefined, JSON.stringify(lists))
  both.kernel.release()
})

test('edges: an empty catalogue, one record, a record with no bundle, an empty list', () => {
  const same = (count: number, records: Ranked[], bootstrap: Ranked[], frames: PackedLists[]) => {
    const both = bothRanks(count, records, bootstrap)
    frames.forEach((lists, frame) =>
      assert.equal(compared(both, lists), undefined, `frame ${frame}`),
    )
    both.kernel.release()
  }
  same(
    0,
    [{}],
    [],
    [
      { shown: [], cut: [] },
      { shown: [], cut: [0] },
    ],
  )
  const one = { requestIndex: 0 }
  same(
    1,
    [one],
    [one],
    [
      { shown: [], cut: [0] },
      { shown: [], cut: [] },
    ],
  )
  const root = { requestIndex: 0 },
    empty = { requestIndex: 1, dependencies: [] },
    plain = { requestIndex: 2 },
    child = { requestIndex: 3, dependencies: [root] }
  same(
    4,
    [root, empty, plain, child],
    [root],
    [
      { shown: [2], cut: [1, 2, 1] },
      { shown: [], cut: [3, 1] },
    ],
  )
})

test('a rank closed in one frame, left out of the next, then cut again brings its bundles back', () => {
  const root = { requestIndex: 0 },
    mid = { requestIndex: 1, dependencies: [root] },
    leaf = { requestIndex: 2, dependencies: [root, mid] },
    other = { requestIndex: 3 }
  const kernel = kernelRanks(4, [root, mid, leaf, other], [])
  const held = [[2, 2, 3], [3], [2, 3], [1, 2]].map((cut) => kernel.frame({ shown: [], cut }).held)
  assert.deepEqual(held, [[2, 3, 0, 1], [3], [2, 3, 0, 1], [1, 2, 0]])
  kernel.release()
})

test('a moved frame reads no record: the bundles are the tables in the arena', () => {
  const root: Ranked = { requestIndex: 0, dependencies: [] },
    mid: Ranked = { requestIndex: 1, dependencies: [root] },
    shared = [root, mid]
  // Records of rank 2 sharing their bundle's list, one holding an equal copy, one past the table.
  const records = [root, mid, { requestIndex: 2, dependencies: shared }]
  records.push(
    { requestIndex: 2, dependencies: shared },
    { requestIndex: 2, dependencies: [...shared] },
    { requestIndex: 7, dependencies: [mid] },
  )
  const kernel = kernelRanks(3, records, [root])
  const reads = countBundleReads(records)
  assert.deepEqual(kernel.frame({ shown: [1], cut: [2, 3, 4, 5] }).held, [0, 1, 2])
  assert.equal(reads.count, 0)
  kernel.release()
})

test("Emerald's recorded inputs: the kernel's ranks equal the oracle's through every transition", () => {
  const { capacity, records, bootstrap, a, b } = emeraldRanks()
  const both = bothRanks(capacity, records, bootstrap)
  // First, A to B, B to A, A to A, B to B.
  ;[a, b, a, a, b, b].forEach((lists, frame) => {
    assert.equal(compared(both, lists), undefined, `frame ${frame}`)
  })
  const { held } = both.kernel.frame(a)
  assert.ok(held.length > 700, `a frame keeps most ranks: ${held.length}`)
  both.kernel.release()
})
