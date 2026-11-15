// A rank a compaction gives back and a later request takes again is tabled for that request's
// bundles (`vacateRanks`, `tableClosures`): its entry made among the others, which keep theirs, none
// untabled — where the old request's entry met the new bundles and lost its entry for good, its
// pages closed from their own lists every frame and every packed page laid out again (#1599); in
// the room of the entry it replaces where its list fits, the others written where they must move
// alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createRankClosures,
  tableClosures,
  vacateRanks,
  type RankClosures,
  type Ranked,
} from './rankClosures.ts'
import { heapInts, type Ints } from '../../wasm/arenaInts.ts'

/** Each rank's bundles as the table holds them, `null` for a rank closed from its records. */
function entriesOf(c: RankClosures) {
  const starts = c.starts.view,
    ranks = c.ranks.view,
    tabled = c.tabled.view
  return Array.from({ length: c.count }, (_, rank) =>
    tabled[rank] ? Array.from(ranks.subarray(starts[rank], starts[rank + 1])) : null,
  )
}

test('a rank given back and taken again by a request of other bundles is tabled for the new one', () => {
  const r0: Ranked = { requestIndex: 0 },
    r1: Ranked = { requestIndex: 1, dependencies: [r0] },
    r3: Ranked = { requestIndex: 3, dependencies: [r1] }
  const c = createRankClosures(heapInts)
  tableClosures(c, [r0, r1, { requestIndex: 2, dependencies: [r0, r1] }, r3], 4)
  assert.deepEqual(entriesOf(c), [[], [0], [0, 1], [1]])
  // Rank 2's records let go, a compaction gives it back; another request takes it, two of its
  // records naming three bundles where the old named two.
  vacateRanks(c, [2])
  const taken = () => ({ requestIndex: 2, dependencies: [r3, r1, r0] })
  tableClosures(c, [taken(), taken()], 4)
  assert.deepEqual(entriesOf(c), [[], [0], [3, 1, 0], [1]], 'the others keep their entries')
  assert.equal(c.untabled, 0, 'nothing untabled')
  // The last rank given back, then taken again by a growth past the table; a record of a held rank
  // naming other bundles still takes that one out.
  vacateRanks(c, [3])
  tableClosures(
    c,
    [
      { requestIndex: 3, dependencies: [r0] },
      { requestIndex: 4, dependencies: [r1, r0] },
      { requestIndex: 1, dependencies: [] },
    ],
    5,
  )
  assert.deepEqual(entriesOf(c), [[], null, [3, 1, 0], [0], [1, 0]])
  assert.equal(c.untabled, 1)
  assert.equal(c.vacant.size, 0, 'every rank taken again is held')
})

test('a vacant rank no growth takes keeps its room; its records disagreeing leave it closed from them', () => {
  const r0: Ranked = { requestIndex: 0 },
    r1: Ranked = { requestIndex: 1, dependencies: [r0] }
  const c = createRankClosures(heapInts)
  tableClosures(c, [r0, r1, { requestIndex: 2, dependencies: [r1] }], 3)
  vacateRanks(c, [1, 2])
  // A growth past the table takes neither: both stay vacant, the entries as they were.
  tableClosures(c, [{ requestIndex: 3, dependencies: [r0] }], 4)
  assert.deepEqual(entriesOf(c), [[], [0], [1], [0]])
  assert.deepEqual([...c.vacant].sort(), [1, 2])
  // Rank 1 taken by a request whose records disagree: closed from them, as a new rank would be.
  tableClosures(
    c,
    [
      { requestIndex: 1, dependencies: [r0] },
      { requestIndex: 1, dependencies: [] },
    ],
    4,
  )
  assert.deepEqual(entriesOf(c), [[], null, [1], [0]])
  assert.deepEqual([...c.vacant], [2])
  assert.equal(c.untabled, 0)
})

/** A typed array method's arguments: a value or a list, then a start and an end. */
type Args = readonly [unknown, number?, number?]

/** The words a mutating method of a typed array writes, by its arguments: `set`, `copyWithin` and
 *  `fill`, the ones the tables are written with. */
const WRITES = new Map<PropertyKey, (length: number, args: Args) => number>([
  ['set', (_, [source]) => (source as ArrayLike<number>).length],
  ['copyWithin', (length, [, start = 0, end = length]) => end - start],
  ['fill', (length, [, start = 0, end = length]) => end - start],
])

/** Lists on the heap whose writes `writes` counts: each word written through a view, one at a time
 *  or by a method (`WRITES`), and each carried over to a larger room. */
function countedInts(writes: { words: number }) {
  const handler: ProxyHandler<Int32Array> = {
    set(target, key, value) {
      writes.words++
      return Reflect.set(target, key, value)
    },
    get(target, key) {
      const value = Reflect.get(target, key, target)
      if (typeof value !== 'function') return value
      const written = WRITES.get(key)
      return (...args: unknown[]) => {
        if (written) writes.words += written(target.length, args as unknown as Args)
        return value.apply(target, args)
      }
    },
  }
  return (): Ints => {
    const ints = heapInts()
    let seen: Int32Array | undefined, counted: Int32Array | undefined
    return {
      get view() {
        if (ints.view !== seen) counted = new Proxy((seen = ints.view), handler)
        return counted!
      },
      offset: -1,
      fit(length: number, kept = 0) {
        const before = ints.view
        ints.fit(length, kept)
        if (ints.view !== before) writes.words += kept
      },
      release: () => ints.release(),
    }
  }
}

// Given-back ranks are taken lowest first: written from the rank taken to the table's end, each
// join after a compaction wrote about the whole table. A list that fits the room of the entry it
// replaces is written there, -1 past it — a bundle of no rank, which marks nothing, and which a
// record naming the list alone still finds the same —; one that does not moves what lies past it,
// each block once, the vacant ranks of one growth together. Mutants: the entries from the lowest
// rank taken to the end written again, red; the room past a list read as bundles, red.
test('a vacant rank taken again writes its own entry: in its room where its list fits, the rest moved only where it does not', () => {
  const writes = { words: 0 },
    c = createRankClosures(countedInts(writes)),
    count = 1000
  // Each rank installed after the one before it and the first.
  const records: Ranked[] = []
  for (let rank = 0; rank < count; rank++)
    records.push({ requestIndex: rank, dependencies: rank ? [records[rank - 1], records[0]] : [] })
  tableClosures(c, records, count)
  const expected = records.map(({ dependencies }) => dependencies!.map((rec) => rec.requestIndex!))
  assert.deepEqual(entriesOf(c), expected)
  // Rank 1 given back, taken by a request of one bundle: its room's two words and its tabled one.
  vacateRanks(c, [1])
  writes.words = 0
  const taken = { requestIndex: 1, dependencies: [records[5]] }
  tableClosures(c, [taken], count)
  assert.equal(writes.words, 3, 'its room and its tabled word written, nothing else')
  expected[1] = [5, -1]
  assert.deepEqual(entriesOf(c), expected)
  tableClosures(c, [{ ...taken }], count)
  assert.equal(c.untabled, 0, 'a record of it naming the same bundle keeps its entry')
  // Ranks 2 and 600 given back in one growth, taken by requests of three bundles and of one, and a
  // rank past the table: what lies past rank 2 moves by one, the rest in place.
  vacateRanks(c, [600, 2])
  const grown = [
    { requestIndex: 600, dependencies: [records[7]] },
    { requestIndex: count, dependencies: [records[3]] },
    { requestIndex: 2, dependencies: [records[7], records[8], records[9]] },
  ]
  tableClosures(c, grown, count + 1)
  expected[2] = [7, 8, 9]
  expected[600] = [7, -1]
  expected[count] = [3]
  assert.deepEqual(entriesOf(c), expected)
  assert.equal(c.untabled, 0)
  assert.equal(c.vacant.size, 0)
})
