// The tables by page hold a row a page of a primitive, shared by its placements (#1606): the ranks
// retained are those of a catalogue that holds a row a packed page, the bundles of a page's own
// included, across growths and as an actor's pages change; and a placement that joins reads no record
// and takes no row. A row a packed page weighed eight bytes a page of a placement: the module refused
// the room of sixteen thousand placements of a mesh of thirteen thousand pages.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PageRec } from '../selection/types.ts'
import { createPackedPages } from '../selection/catalogue.ts'
import { postPackedBases } from '../selection/placements.ts'
import { lcgRandom } from '../../../../math/src/sequence/random.ts'
import { countedList } from '../../gpu/core/selection.fixture.ts'
import { createHostRankDelta } from './hostRanks.ts'
import type { Ranked } from './rankClosures.ts'
import type { SdkWasm } from '../../wasm/sdkWasm.ts'

// The module the tests are handed, its arena's refusal in this file's hands: an instance's exports are
// frozen, so the one instantiated is copied with that entry watched.
const arena = { refuses: false }
const instantiate = WebAssembly.instantiate
WebAssembly.instantiate = (async (...args: Parameters<typeof instantiate>) => {
  const made = (await instantiate(...args)) as unknown as WebAssembly.Instance
  const exports = made.exports as unknown as SdkWasm
  const arena_alloc = (bytes: number) => (arena.refuses ? 0 : exports.arena_alloc(bytes))
  return { exports: { ...exports, arena_alloc } }
}) as unknown as typeof instantiate
const { arenaList, countBundleReads } = await import('./hostRanks.fixture.ts')
WebAssembly.instantiate = instantiate

const CAPACITY = 24
const random = lcgRandom(1606)
const below = (n: number) => Math.floor(random() * n)

/** A primitive of `count` pages: some ranked past the table, closed from their own bundles. */
function primitive(count: number) {
  const pages: Ranked[] = []
  for (let i = 0; i < count; i++)
    pages.push({ requestIndex: below(CAPACITY + 8), dependencies: pages.slice(0, below(3)) })
  return pages as PageRec[]
}

const URLS = Array.from({ length: CAPACITY }, (_, rank) => `r${rank}`)

/** Two deltas over the primitives of `shapes` placed by `drawn`: one that shares rows, and the oracle,
 *  a list that places no root. `reads` counts the records the first reads. */
function session(shapes: PageRec[][], drawn: number[]) {
  const roots = drawn.map((at) => ({ pages: shapes[at] })),
    placement = postPackedBases(roots),
    pages = createPackedPages(roots, placement),
    cover = [shapes[1][3], shapes[0][0]] as Ranked[]
  const flat = {
    get length() {
      return pages.length
    },
  }
  const both = [pages, flat].map((list) => {
    const ranks = createHostRankDelta(CAPACITY, URLS, shapes.flat() as Ranked[])
    ranks.place(list, pages.recordOf, cover)
    return ranks
  })
  return {
    roots,
    placement,
    both,
    join(added: number[]) {
      for (const at of added) roots.push({ pages: shapes[at] })
      postPackedBases(roots, placement)
      for (const ranks of both) ranks.layOut()
    },
    /** Twenty moved frames of random lists: the same ranks held, in the same order. */
    agree() {
      for (let frame = 0; frame < 20; frame++) {
        const some = () => arenaList(Array.from({ length: below(9) }, () => below(pages.length)))
        const lists = [some(), some()]
        const [shared, oracle] = both.map((ranks) => {
          const { held, heldCount } = ranks.retain(lists[0], lists[1])
          return countedList(held, heldCount)
        })
        assert.deepEqual(shared, oracle)
        for (const list of lists) list.ints.release()
      }
    },
    release: () => both.forEach((ranks) => ranks.release()),
  }
}

test('placements that share rows retain what a row a packed page does, across growths', () => {
  const s = session([primitive(7), primitive(12), primitive(0), primitive(5)], [0, 1, 0, 2, 0])
  s.agree()
  for (const added of [[3, 3, 1, 1], [0, 2, 3], [2]]) {
    s.join(added)
    s.agree()
  }
  s.release()
})

test('an actor whose pages change moves its placements alone, whoever shared its rows', () => {
  const blank = primitive(6),
    s = session([primitive(7), primitive(12), blank], [2, 0, 2, 1, 2])
  s.agree()
  // Every placement of it, then one of three: the others keep what they read.
  for (const drawn of [[0, 2, 4], [2]]) {
    const pages = primitive(6)
    for (const at of drawn) s.roots[at].pages = pages
    for (const at of drawn)
      for (const ranks of s.both) ranks.repage(s.placement.baseOfRoot[at], pages.length)
    s.agree()
  }
  s.join([2, 0])
  s.agree()
  s.release()
})

test('a placement that joins reads no record and takes no row', () => {
  const mesh = primitive(1000),
    reads = countBundleReads(mesh as Ranked[])
  const roots = [{ pages: mesh }],
    placement = postPackedBases(roots),
    pages = createPackedPages(roots, placement),
    ranks = createHostRankDelta(CAPACITY, URLS, [])
  ranks.place(pages, pages.recordOf, [])
  for (let i = 0; i < 300; i++) roots.push({ pages: mesh })
  postPackedBases(roots, placement)
  const before = reads.count
  let longest = 0
  const { Int32Array: made } = globalThis
  globalThis.Int32Array = new Proxy(made, {
    construct(target, args) {
      if (typeof args.at(-1) === 'number') longest = Math.max(longest, args.at(-1))
      return Reflect.construct(target, args)
    },
  })
  try {
    ranks.layOut()
  } finally {
    globalThis.Int32Array = made
  }
  assert.equal(reads.count, before)
  assert.ok(longest <= 1000, `a table of ${longest} integers for 301 placements`)
  ranks.release()
})

test('a layout the module refuses room is laid out whole by the next one, and no pass reads it before', () => {
  const s = session([primitive(7), primitive(12), primitive(900)], [0, 1, 0])
  s.agree()
  arena.refuses = true
  try {
    assert.throws(() => s.join([2, 0]), /WASM_INTS_MEMORY/)
  } finally {
    arena.refuses = false
  }
  assert.throws(() => s.agree(), /RANKS_LAYOUT_STALE/)
  for (const ranks of s.both) ranks.layOut()
  s.agree()
  s.release()
})

/** `run`, the module refusing any room. */
function refused(run: () => void) {
  arena.refuses = true
  try {
    assert.throws(run, /WASM_INTS_MEMORY/)
  } finally {
    arena.refuses = false
  }
}

/** The ranks kept of `cover`, a page `shown` or none, over the placements of `mesh`. */
function keeper(mesh: Ranked[], cover: Ranked[]) {
  const roots = [{ pages: mesh as PageRec[] }],
    pages = createPackedPages(roots, postPackedBases(roots)),
    ranks = createHostRankDelta(CAPACITY, URLS, mesh)
  const kept = (...cut: number[]) => {
    const { held, heldCount } = ranks.retain(arenaList([]), arenaList(cut))
    return countedList(held, heldCount)
  }
  return { ranks, kept, place: () => ranks.place(pages, pages.recordOf, cover) }
}

test('a cover the module refuses room leaves the tables whole: the passes keep what they kept', () => {
  const cover: Ranked[] = [{ requestIndex: 3 }, { requestIndex: 5 }],
    { ranks, kept, place } = keeper(primitive(7), cover)
  place()
  assert.deepEqual(kept(), [3, 5])
  // The records of another source join the cover, before its roots do (`growCatalogue`).
  for (let i = 0; i < 500; i++) cover.push({ requestIndex: 7 })
  refused(() => ranks.layOut())
  assert.deepEqual(kept(), [3, 5])
  ranks.layOut()
  assert.deepEqual(kept(), [3, 5, 7])
  ranks.release()
})

test('a rank that leaves the table as the module refuses a layout keeps its pages’ bundles', () => {
  const mesh: Ranked[] = [{ requestIndex: 1, dependencies: [{ requestIndex: 2 }] }],
    cover: Ranked[] = [{ requestIndex: 3 }],
    { ranks, kept, place } = keeper(mesh, cover)
  place()
  assert.deepEqual(kept(0), [3, 1, 2])
  for (let i = 0; i < 500; i++) cover.push({ requestIndex: 3 })
  // Another record of rank 1, of other bundles: its pages are closed from their own from then on.
  refused(() => ranks.grow(CAPACITY, [{ requestIndex: 1, dependencies: [{ requestIndex: 4 }] }]))
  assert.deepEqual(kept(0), [3, 1, 2])
  ranks.release()
})

test('a first layout the module refuses is no empty set: the pass is refused by name', () => {
  const { ranks, kept, place } = keeper(primitive(900), [])
  refused(place)
  assert.throws(() => kept(0), /RANKS_LAYOUT_STALE/)
  ranks.layOut()
  assert.ok(kept(0))
  ranks.release()
})
