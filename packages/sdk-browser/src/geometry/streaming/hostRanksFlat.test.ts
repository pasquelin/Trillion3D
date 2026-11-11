// The retained ranks read off the table of the bundles a rank is installed after (#1569) equal the
// walk they replace, kept here as the reference: each record's rank read off it, the records of its
// bundles walked, the ranks gathered in a `number[]` cut to zero each pass. Entered, exited and held,
// in their order, frame after frame, on generated catalogues: bundles installed after random lower
// ones, records sharing their bundle's list or holding an equal copy, ranks whose records disagree,
// records without a rank or past the table, and a catalogue grown midway.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHostRankDelta } from './hostRanks.ts'
import type { Ranked } from './rankClosures.ts'
import { createCutDelta } from '../cut/adoption/delta.ts'
import { lcgRandom } from '../../../../math/src/sequence/random.ts'
import { countedList as read } from '../../gpu/core/selection.fixture.ts'
import {
  closedPass,
  countBundleReads,
  countInt32Reads,
  typedArraysMade,
} from './hostRanks.fixture.ts'

type Lists = { bootstrap: readonly Ranked[]; shown: readonly Ranked[]; cut: readonly Ranked[] }
type Listed = { entered: number[]; exited: number[]; held: number[] }

/** The walk before the table, as it stood: the reference. */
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
    frame({ bootstrap, shown, cut }: Lists): Listed {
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

/** The engine's delta over the same lists. */
function flatFrame(delta: ReturnType<typeof createHostRankDelta>, lists: Lists): Listed {
  delta.begin()
  delta.mark(lists.bootstrap)
  delta.mark(lists.shown)
  delta.markClosed(lists.cut)
  const d = delta.finish()
  return {
    entered: read(d.entered, d.enteredCount),
    exited: read(d.exited, d.exitedCount),
    held: read(d.held, d.heldCount),
  }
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

/** A frame's lists over `records`: runs of one record, as placements of one page come. */
function frameLists(next: () => number, records: readonly Ranked[], bootstrap: readonly Ranked[]) {
  const list = (length: number) => {
    const out: Ranked[] = []
    for (let i = 0, rec = records[0]; i < length; i++) {
      if (next() < 0.4) rec = records[Math.floor(next() * records.length)]
      out.push(rec)
    }
    return out
  }
  return { bootstrap, shown: list(Math.floor(next() * 40)), cut: list(Math.floor(next() * 60)) }
}

for (const seed of [1, 7, 1569, 90210]) {
  test(`seed ${seed}: the table's ranks equal the walk's, frame after frame, across a growth`, () => {
    const next = lcgRandom(seed)
    const byRank: Ranked[][] = []
    const records = bundles(next, 0, 30, byRank)
    // Records the table does not hold: without a rank, past it.
    records.push({ dependencies: [byRank[3][0]] }, { requestIndex: 99, dependencies: records })
    const urls = Array.from({ length: 40 }, (_, rank) => `r${rank}`)
    const flat = createHostRankDelta(30, urls, records),
      reference = referenceRanks(30)
    const bootstrap = records.filter(() => next() < 0.1)
    let lists = frameLists(next, records, bootstrap)
    for (let frame = 0; frame < 120; frame++) {
      if (frame === 60) {
        const added = bundles(next, 30, 10, byRank)
        // A record joining a held rank with its bundles, another naming others: that rank leaves the table.
        added.push({ requestIndex: 4, dependencies: byRank[4][0].dependencies })
        added.push({ requestIndex: 5, dependencies: [byRank[29][0]] })
        for (const rec of added) records.push(rec)
        flat.grow(40, added)
        reference.grow(40)
      }
      // A frame in four keeps the lists it had: an empty delta.
      if (frame % 4) lists = frameLists(next, records, bootstrap)
      assert.deepEqual(flatFrame(flat, lists), reference.frame(lists), `frame ${frame}`)
    }
  })
}

/** Both deltas over `frames`, compared frame by frame. */
function sameOver(count: number, records: readonly Ranked[], frames: readonly Lists[]) {
  const flat = createHostRankDelta(count, [], records),
    reference = referenceRanks(count)
  frames.forEach((lists, frame) =>
    assert.deepEqual(flatFrame(flat, lists), reference.frame(lists), `frame ${frame}`),
  )
}

test('edges: no record, one, one with no bundle, an empty list, a rank at the capacity', () => {
  const none: Ranked[] = []
  sameOver(0, none, [
    { bootstrap: none, shown: none, cut: none },
    { bootstrap: none, shown: none, cut: [{}] },
  ])
  const one = { requestIndex: 0 }
  sameOver(
    1,
    [one],
    [
      { bootstrap: [one], shown: none, cut: [one] },
      { bootstrap: none, shown: none, cut: none },
    ],
  )
  const root = { requestIndex: 0 },
    empty = { requestIndex: 1, dependencies: [] },
    plain = { requestIndex: 2 },
    child = { requestIndex: 3, dependencies: [root] }
  const all = [root, empty, plain, child]
  sameOver(4, all, [
    { bootstrap: none, shown: [plain], cut: [empty, plain, empty] },
    { bootstrap: [root], shown: none, cut: [child, empty] },
  ])
  // A record ranked exactly at the capacity names no address: its bundles are kept, never its rank.
  const past = { requestIndex: 4, dependencies: [root] }
  sameOver(4, all, [
    { bootstrap: none, shown: [past], cut: [past, plain] },
    { bootstrap: none, shown: none, cut: [past] },
  ])
})

test('a rank closed in one frame, left out of the next, then cut again brings its bundles back', () => {
  const root = { requestIndex: 0 },
    mid = { requestIndex: 1, dependencies: [root] },
    leaf = { requestIndex: 2, dependencies: [root, mid] },
    other = { requestIndex: 3 }
  const none: Ranked[] = []
  const frames = [[leaf, leaf, other], [other], [leaf, other], [mid, leaf]].map((cut) => ({
    bootstrap: none,
    shown: none,
    cut,
  }))
  sameOver(4, [root, mid, leaf, other], frames)
  const flat = createHostRankDelta(4, [], [root, mid, leaf, other])
  const held = frames.map((lists) => flatFrame(flat, lists).held)
  assert.deepEqual(held, [[2, 3, 0, 1], [3], [2, 3, 0, 1], [1, 2, 0]])
})

test('a frame of the marks makes no list: its lists are grown to the longest pass, then kept', () => {
  const next = lcgRandom(3)
  const byRank: Ranked[][] = []
  const records = bundles(next, 0, 50, byRank)
  const delta = createHostRankDelta(50, [], records)
  const bootstrap = records.slice(0, 5)
  flatFrame(delta, { bootstrap, shown: records, cut: records })
  for (let frame = 0; frame < 50; frame++) {
    const lists = frameLists(next, records, bootstrap)
    const made = typedArraysMade(() => flatFrame(delta, lists))
    assert.equal(made, 0, `frame ${frame}`)
  }
})

test('a moved frame reads no bundle of a tabled rank: the table is used, not the records', () => {
  const root: Ranked = { requestIndex: 0, dependencies: [] },
    mid: Ranked = { requestIndex: 1, dependencies: [root] },
    shared = [root, mid]
  // Records of rank 2 sharing their bundle's list, and one holding an equal copy of it.
  const records = [root, mid, { requestIndex: 2, dependencies: shared }]
  records.push(
    { requestIndex: 2, dependencies: shared },
    { requestIndex: 2, dependencies: [...shared] },
  )
  const delta = createHostRankDelta(3, [], records)
  const reads = countBundleReads(records)
  closedPass(delta, records)
  assert.equal(reads.count, 0)
})

test('a growth that adds no rank still checks the ranks held', () => {
  const root = { requestIndex: 0 },
    other = { requestIndex: 1 },
    leaf = { requestIndex: 2, dependencies: [root] }
  const flat = createHostRankDelta(3, [], [root, other, leaf]),
    reference = referenceRanks(3)
  const late = { requestIndex: 2, dependencies: [other] }
  flat.grow(3, [late])
  reference.grow(3)
  const lists = { bootstrap: [], shown: [], cut: [late, leaf] }
  assert.deepEqual(flatFrame(flat, lists), reference.frame(lists))
})

test('a rank placed many times walks its bundles once a pass', () => {
  // No record tabled: each walk reads its bundles' ranks off the records, the root's once a list.
  let reads = 0
  const root = {
      get requestIndex() {
        return (reads++, 0)
      },
    },
    mid = { requestIndex: 1, dependencies: [root] },
    leaf = { requestIndex: 2, dependencies: [root, mid] }
  const delta = createHostRankDelta(3, [], [])
  closedPass(delta, [leaf, mid, leaf, leaf, mid])
  assert.equal(reads, 2, "the leaf's bundles once, the mid's once")
})

test('a tabled rank placed many times reads its bundles off the table once a pass', () => {
  // Each landing the second of two alike, so the same ranks are held: a placement more reads at
  // most its rank's offsets, and two read fewer entries than the leaf's eight bundles.
  const roots = Array.from({ length: 8 }, (_, requestIndex) => ({ requestIndex }))
  const leaf = { requestIndex: 8, dependencies: roots }
  const { made: delta, reads } = countInt32Reads(() => createHostRankDelta(9, [], [...roots, leaf]))
  const landed = (cut: readonly Ranked[]) => {
    closedPass(delta, cut)
    reads.count = 0
    closedPass(delta, cut)
    return reads.count
  }
  const more = landed([leaf, leaf, leaf]) - landed([leaf])
  assert.ok(more < roots.length, `${more} entries read for two placements more`)
})

test('a fractional or NaN rank names no address: neither marked, nor tabled as another rank', () => {
  // The walk would mark them, so the oracle is the held list itself.
  const half = { requestIndex: 1.5 },
    nan = { requestIndex: NaN },
    leaf = { requestIndex: 2, dependencies: [half, nan] }
  const records = [{ requestIndex: 0 }, half, nan, leaf]
  // The leaf's bundles read off the table, then closed from its record.
  for (const tabled of [records, []]) {
    const delta = createHostRankDelta(3, [], tabled)
    const lists = { bootstrap: [half], shown: [nan], cut: [half, nan, leaf] }
    assert.deepEqual(flatFrame(delta, lists).held, [2], `${tabled.length} records tabled`)
  }
})
