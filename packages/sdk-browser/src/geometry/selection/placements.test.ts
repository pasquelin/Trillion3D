// A packed rank names its root through the roots' first ranks alone (`rootOfPacked`): the index
// holds a word a root, never one a page, and reads every rank as the per-page table it replaces
// did — empty roots included, ranks past the packing none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { openBuckets, postPackedBases, rootOfPacked, type PlacementIndex } from './placements.ts'
import { lastAtMost } from '../../../../math/src/scalar/search.ts'
import { lcgRandom } from '../../../../math/src/sequence/random.ts'
import { identityRoots } from './placements.fixture.ts'

test('a packed rank is its root’s, empty roots skipped, past the packing none', () => {
  const next = lcgRandom(5)
  for (let layout = 0; layout < 50; layout++) {
    const counts = Array.from({ length: 1 + Math.floor(next() * 40) }, () =>
      next() < 0.3 ? 0 : Math.floor(next() * 9),
    )
    const roots = counts.map((n) => ({ pages: new Array(n).fill(0) }))
    const index = postPackedBases(roots)
    const owner = counts.flatMap((n, rank) => new Array<number>(n).fill(rank))
    assert.equal(index.packedCount, owner.length)
    for (let packed = -2; packed < owner.length + 3; packed++)
      assert.equal(rootOfPacked(index, packed), owner[packed] ?? -1, `layout ${layout}, ${packed}`)
    // In any order: the root found last only spares a search.
    for (let k = 0; k < 40; k++) {
      const packed = Math.floor(next() * (owner.length + 4)) - 2
      assert.equal(rootOfPacked(index, packed), owner[packed] ?? -1, `layout ${layout}, ${packed}`)
    }
  }
})

test('the index holds a word a root and a word a bucket, whatever the pages', () => {
  for (const pages of [1, 1000, 100_000]) {
    const roots = Array.from({ length: 50 }, () => ({ pages: { length: pages } as unknown[] }))
    const index = postPackedBases(roots)
    const words = Object.values(index).reduce(
      (sum: number, value) => sum + (ArrayBuffer.isView(value) ? value.byteLength / 4 : 0),
      0,
    )
    assert.equal(words, roots.length + Math.ceil((50 * pages) / 16), `${pages} pages a root`)
    assert.equal(rootOfPacked(index, 50 * pages - 1), 49)
  }
})

/** A root of `n` pages. */
const pagesOf = (n: number) => ({ pages: { length: n } as unknown[] })

/** The root the binary search over all the bases gives: what the lookup answered before buckets. */
const searched = (index: PlacementIndex, packed: number) =>
  packed >= 0 && packed < index.packedCount && index.baseOfRoot.length
    ? lastAtMost(index.baseOfRoot, packed)
    : -1

function assertEqualEverywhere(index: PlacementIndex, what: string) {
  for (let packed = -2; packed < index.packedCount + 20; packed++)
    assert.equal(rootOfPacked(index, packed), searched(index, packed), `${what}, rank ${packed}`)
}

test('the bucketed lookup is the binary search for every rank of random layouts', () => {
  const next = lcgRandom(11)
  for (let layout = 0; layout < 200; layout++) {
    // Short, long, empty-heavy and one-root layouts; a bucket edge falls inside and on roots.
    const heavy = next() < 0.3 ? 0.9 : 0.2
    const counts = Array.from({ length: 1 + Math.floor(next() * 120) }, () =>
      next() < heavy ? 0 : Math.floor(next() * 40),
    )
    const roots = counts.map((n) => ({ pages: new Array(n).fill(0) }))
    assertEqualEverywhere(postPackedBases(roots), `layout ${layout}`)
  }
})

test('a layout that grows and is rewritten in place answers for the new bases', () => {
  const next = lcgRandom(3)
  const index: PlacementIndex = { baseOfRoot: new Int32Array(0), packedCount: 0 }
  let roots: { pages: unknown[] }[] = []
  for (let step = 0; step < 40; step++) {
    // Grow by roots, now and then rewrite the whole list.
    if (next() < 0.2) roots = []
    for (let r = Math.floor(next() * 30); r >= 0; r--)
      roots.push({ pages: new Array(next() < 0.25 ? 0 : Math.floor(next() * 50)).fill(0) })
    assert.equal(postPackedBases(roots, index), index, 'in place')
    assertEqualEverywhere(index, `step ${step}`)
  }
})

test('roots placed one by one keep their buckets with no rebuild', () => {
  const next = lcgRandom(8)
  for (let layout = 0; layout < 60; layout++) {
    const room = 2 + Math.floor(next() * 90)
    const index: PlacementIndex = {
      baseOfRoot: new Int32Array(room).fill(0x7fffffff),
      packedCount: 0,
      bucketRoot: new Int32Array(0),
    }
    const counts: number[] = []
    for (let root = 0; root < room; root++) {
      const from = index.packedCount
      index.baseOfRoot[root] = from
      counts.push(next() < 0.3 ? 0 : Math.floor(next() * 40))
      index.packedCount += counts[root]
      openBuckets(index, root, from)
      assertEqualEverywhere(index, `layout ${layout}, root ${root}`)
      // The table is the rebuilt one, not merely one a scan can still correct.
      const fresh = postPackedBases(counts.map(pagesOf)).bucketRoot!
      assert.deepEqual(index.bucketRoot!.subarray(0, fresh.length), fresh, `buckets, root ${root}`)
    }
  }
})

test('the last root, roots of no page at either end and a bucket edge on a base', () => {
  // The ranks a bucket covers, read off a packing of exactly 2^20 ranks.
  const edge = 2 ** 20 / postPackedBases([pagesOf(2 ** 20)]).bucketRoot!.length
  for (const counts of [
    [0, 0, edge, 0, 0, edge, 0],
    [edge, edge, edge],
    [edge - 1, 1, edge + 1, 0, 3 * edge],
    [1],
  ]) {
    const roots = counts.map((n) => ({ pages: new Array(n).fill(0) }))
    assertEqualEverywhere(postPackedBases(roots), counts.join())
  }
})

test('the identity root of the tests names itself for every packed rank, past any bucket', () => {
  // Its index has no bound on the ranks (`identityRoots`): a reader handed it — the transparent
  // pass's entries, a Hi-Z test — finds the one root for each page, as before the buckets.
  const { placement } = identityRoots()
  for (const packed of [0, 1, 15, 16, 17, 1000, 2 ** 30])
    assert.equal(rootOfPacked(placement, packed), 0, `rank ${packed}`)
  assert.equal(rootOfPacked(placement, -1), -1, 'before the packing')
})
