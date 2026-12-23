// The retained cut carries the bundles each of its pages is installed after, each rank's once
// whatever the placements of its pages, and a later image that keeps fewer lets the others go. What
// the host hands the kernel names no address for a rank at the capacity, fractional or NaN, and a
// moved frame makes no typed array (#1569's proofs on the kernel).
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHostRankDelta } from './hostRanks.ts'
import type { Ranked } from './rankClosures.ts'
import { lcgRandom } from '../../../../math/src/sequence/random.ts'
import { countedList as read } from '../../gpu/core/selection.fixture.ts'
import {
  arenaList,
  bothRanks,
  kernelRanks,
  packedList,
  typedArraysMade,
} from './hostRanks.fixture.ts'

const URLS = Array.from({ length: 40 }, (_, rank) => `r${rank}`)

test('the retained cut carries the bundles it is installed after, each placement of a page once', () => {
  const ranked = (requestIndex: number, dependencies?: { requestIndex: number }[]) => ({
    requestIndex,
    dependencies,
  })
  // `a` follows `r` and `m`, which follows `z`: `m` is marked first as a bundle of `a`, then as a
  // page of the cut, which brings its own bundle.
  const r = ranked(0),
    z = ranked(5),
    m = ranked(1, [z]),
    a = ranked(2, [r, m]),
    q = ranked(3),
    b = ranked(4, [q])
  const byNumber = (x: number, y: number) => x - y
  // The packed pages: r, z, m, a, q, b.
  const ranks = kernelRanks(URLS.length, [r, z, m, a, q, b], [], URLS)
  // Three placements of `a` and `b`, then `m` itself.
  const first = ranks.frame({ shown: [], cut: [3, 5, 3, 5, 3, 2] })
  assert.deepEqual(first.held.sort(byNumber), [0, 1, 2, 3, 4, 5])
  // The next image keeps `b` alone: its bundle stays, the others leave.
  const { exited, held } = ranks.frame({ shown: [], cut: [5, 5] })
  assert.deepEqual(
    [held.sort(byNumber), exited.sort(byNumber)],
    [
      [3, 4],
      [0, 1, 2, 5],
    ],
  )
  ranks.release()
})

test('a record ranked exactly at the capacity names no address: its bundles kept, never its rank', () => {
  const root = { requestIndex: 0 },
    plain = { requestIndex: 2 },
    past = { requestIndex: 4, dependencies: [root] }
  const both = bothRanks(4, [root, { requestIndex: 1 }, plain, { requestIndex: 3 }, past], [])
  const held = [
    { shown: [4], cut: [4, 2] },
    { shown: [], cut: [4] },
  ].map((lists) => {
    const { oracle, kernel } = both.frame(lists)
    assert.deepEqual(kernel, oracle, JSON.stringify(lists))
    return kernel.held
  })
  assert.deepEqual(held, [[2, 0], [0]])
  both.kernel.release()
})

test('a fractional or NaN rank names no address: neither marked, nor tabled as another rank', () => {
  // The walk on records before the table marked them, so the oracle is the held list itself.
  const half = { requestIndex: 1.5 },
    nan = { requestIndex: NaN },
    leaf = { requestIndex: 2, dependencies: [half, nan] }
  const records = [{ requestIndex: 0 }, half, nan, leaf]
  // The leaf's bundles read off the rank table, then off its page's own.
  for (const tabled of [records, []]) {
    const delta = createHostRankDelta(3, [], tabled)
    delta.place(records, (packed) => records[packed], [half])
    const shown = arenaList([2]),
      cut = arenaList([1, 2, 3])
    const { held, heldCount } = delta.retain(shown, cut)
    assert.deepEqual(read(held, heldCount), [2], `${tabled.length} records tabled`)
    for (const list of [shown, cut]) list.ints.release()
    delta.release()
  }
})

test('a moved frame makes no typed array: its lists grown to the longest pass, then kept', () => {
  // 128 packed pages over 64 ranks, each rank installed after two lower ones.
  const records: Ranked[] = Array.from({ length: 128 }, (_, page) => ({ requestIndex: page % 64 }))
  records.forEach((rec, page) => {
    const rank = page % 64
    rec.dependencies = rank < 2 ? [] : [records[rank - 1], records[rank >> 1]]
  })
  const kernel = kernelRanks(64, records, records.slice(0, 4))
  const next = lcgRandom(3)
  const pages = (longest: number) =>
    Array.from({ length: Math.floor(next() * longest) }, () => Math.floor(next() * 128))
  // Each list at its longest first, every rank held twice in two orders: the lists, and both of the
  // difference's, which trade places at each difference, given their room.
  const all = [...records.keys()]
  kernel.frame({ shown: all.slice(0, 40), cut: all })
  kernel.frame({ shown: all.slice(0, 40), cut: all.reverse() })
  for (let frame = 0; frame < 50; frame++) {
    packedList(kernel.shown, pages(40))
    packedList(kernel.cut, pages(128))
    const made = typedArraysMade(() => kernel.delta.retain(kernel.shown, kernel.cut))
    assert.equal(made, 0, `frame ${frame}`)
  }
  kernel.release()
})

test('a compaction of the packed pages lays the tables by page out whole: each names its page’s rank', () => {
  const records = [{ requestIndex: 0 }, { requestIndex: 1 }, { requestIndex: 2 }]
  const ranks = kernelRanks(URLS.length, records, [], URLS)
  assert.deepEqual(ranks.frame({ shown: [], cut: [1] }).held, [1])
  // The first page let go: the others take the first packed ranks.
  records.splice(0, 1)
  ranks.delta.layOut(true)
  assert.deepEqual(ranks.frame({ shown: [], cut: [0] }).held, [1], 'the page first now is rank 1’s')
  ranks.release()
})

test('the rows of an actor whose records came, or went, are those of a table laid out afresh', () => {
  const root = { requestIndex: 0 },
    bundle = { requestIndex: 1, dependencies: [root] },
    blank = { requestIndex: -1 }
  // Two placements of an actor of three pages, then another's two; the last closes from its own
  // bundles, its rank past the table.
  const come = [
      bundle,
      { requestIndex: 2, dependencies: [bundle] },
      { requestIndex: 7, dependencies: [root] },
    ],
    other = [{ requestIndex: 3 }, { requestIndex: 4, dependencies: [root] }]
  const pagesOf = (actor: readonly Ranked[]) => [...actor, ...actor, ...other]
  const out = pagesOf([blank, blank, blank]),
    tabled = [root, bundle, come[1], ...other]
  let packed: readonly Ranked[] = out
  const kept = createHostRankDelta(5, [], tabled)
  kept.place({ length: 8 }, (page) => packed[page], [])
  const lists = [arenaList([1, 6]), arenaList([2, 4, 5, 7])]
  const heldBy = (delta: typeof kept) => {
    const { held, heldCount } = delta.retain(lists[0], lists[1])
    return read(held, heldCount).sort((a, b) => a - b)
  }
  const seen = [pagesOf(come), out, pagesOf(come)].map((next) => {
    packed = next
    for (const base of [0, 3]) kept.repage(base, 3)
    const fresh = createHostRankDelta(5, [], tabled)
    fresh.place(next, (page) => next[page], [])
    const held = heldBy(kept)
    assert.deepEqual(held, heldBy(fresh))
    fresh.release()
    return held
  })
  assert.deepEqual(seen, [
    [0, 1, 2, 3, 4],
    [0, 3, 4],
    [0, 1, 2, 3, 4],
  ])
  for (const list of lists) list.ints.release()
  kept.release()
})
