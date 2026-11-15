// A rank a compaction gives back and a later request takes again is tabled for that request's
// bundles (`vacateRanks`, `tableClosures`): its entry made among the others, which keep theirs, none
// untabled — where the old request's entry met the new bundles and lost its entry for good, its
// pages closed from their own lists every frame and every packed page laid out again (#1599).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createRankClosures,
  tableClosures,
  vacateRanks,
  type RankClosures,
  type Ranked,
} from './rankClosures.ts'
import { heapInts } from '../../wasm/arenaInts.ts'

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
