// `byRank` sorts a list of pages in place, the lowest rank first, ties in their order: the same
// list as a stable sort of a copy, whatever the permutation, with none made of its own.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PageRec } from '../selection/types.ts'
import { byRank } from './coverHolders.ts'
import { rec, world } from './sets.fixture.ts'

// No place at open is no failure: a page of the cover the opening's pool could not place stays in
// the cover, missing, and the streaming's next updates load it as a later holder's
// (`../../frame/loop/bootstrap.ts`, `lack`).
test('a page of the open cover the pool found no place for is missing again; a page out of the cover is not', () => {
  const page = rec('a', 0),
    stray = rec('b', 0)
  const { sets } = world([stray], [page])
  assert.deepEqual(
    sets.coverMissing(() => false),
    [],
    'loaded at open: not missing',
  )
  sets.lackCover([page, stray])
  assert.deepEqual(
    sets.coverMissing(() => false),
    [page],
    'no place at open: missing, loaded next',
  )
  assert.deepEqual(
    sets.coverMissing(() => true),
    [],
    'in the pool: missing no more',
  )
})

/** A page standing for a record: its place in the list and its rank. */
type Ranked = PageRec & { place: number; rank: number }

test('byRank orders the list in place like a stable sort of a copy', () => {
  let seed = 7
  const random = (n: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
    return seed % n
  }
  for (const n of [0, 1, 2, 3, 17, 100, 300]) {
    for (let round = 0; round < 20; round++) {
      // Few distinct ranks, so ties are common and their order is what is checked.
      const pages = Array.from({ length: n }, (_, place) => ({ place, rank: random(7) }))
      const expected = pages.slice().sort((a, b) => a.rank - b.rank || a.place - b.place)
      const list = pages as unknown as Ranked[]
      assert.equal(
        byRank(list, (page) => (page as Ranked).rank),
        list,
        'the list itself comes back',
      )
      assert.deepEqual(pages, expected)
    }
  }
})

/** The order the places were sorted in before (`byRank`'s former step, kept here as the oracle):
 *  the built-in sort of a typed array of places, by rank then place. */
const formerOrder = (ranks: readonly number[]) => [
  ...Uint32Array.from(ranks, (_, place) => place).sort((a, b) => ranks[a] - ranks[b] || a - b),
]

test('byRank sorts thousands of pages as the built-in sort of their places did, with no built-in sort and no view of its own', () => {
  let seed = 11
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
  /** Ranks as the pool's queue gives them (whole, -1 for the cover, a page's streaming page's start
   *  shared by its pages) and as the cover's holders do (any float, the largest for none). */
  const shapes = {
    queue: (n: number) => Array.from({ length: n }, () => Math.floor(random() * (n / 40)) - 1),
    cover: (n: number) =>
      Array.from({ length: n }, () =>
        random() < 0.1 ? Number.MAX_VALUE : random() < 0.2 ? 0 : random() * 1e6 - 5e5,
      ),
  }
  const typedArrays = Object.getPrototypeOf(Uint32Array.prototype) as {
    sort: (...order: unknown[]) => unknown
    subarray: (...range: unknown[]) => unknown
  }
  const { sort, subarray } = typedArrays
  let builtIns = 0
  for (const n of [0, 1, 2, 16, 17, 1000, 5000, 20000])
    for (const [name, make] of Object.entries(shapes)) {
      const ranks = make(n)
      const pages = ranks.map((rank, place) => ({ place, rank })) as unknown as Ranked[]
      const expected = formerOrder(ranks)
      typedArrays.sort = function (this: unknown, ...order) {
        builtIns++
        return sort.apply(this, order as [])
      }
      typedArrays.subarray = function (this: unknown, ...range) {
        builtIns++
        return subarray.apply(this, range as [])
      }
      try {
        byRank(pages, (page) => (page as Ranked).rank)
      } finally {
        typedArrays.sort = sort
        typedArrays.subarray = subarray
      }
      assert.deepEqual(
        pages.map((page) => page.place),
        expected,
        `${n} pages, ${name}'s ranks`,
      )
    }
  assert.equal(builtIns, 0, 'the places sorted by the engine’s stable sort, in its scratch')
})
