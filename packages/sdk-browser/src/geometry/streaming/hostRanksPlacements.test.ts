// The tables by page read a primitive's records once, its other placements' rows copied (#1606):
// the ranks retained are those of a layout that reads every record, bundles of a page's own
// included, across growths; and a placement that joins reads no record. Sixteen thousand placements
// of a mesh of thousands of pages, each record read, held the page's thread for seconds a join.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PageRec } from '../selection/types.ts'
import { createPackedPages } from '../selection/catalogue.ts'
import { postPackedBases } from '../selection/placements.ts'
import { lcgRandom } from '../../../../math/src/sequence/random.ts'
import { countedList } from '../../gpu/core/selection.fixture.ts'
import { createHostRankDelta } from './hostRanks.ts'
import { arenaList } from './hostRanks.fixture.ts'
import type { Ranked } from './rankClosures.ts'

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

test('placements laid out by copy retain what a layout that reads every record does, and read none', () => {
  const shapes = [primitive(7), primitive(12), primitive(0), primitive(5)],
    records = shapes.flat() as Ranked[],
    roots = [0, 1, 0, 2, 0].map((at) => ({ pages: shapes[at] })),
    placement = postPackedBases(roots),
    pages = createPackedPages(roots, placement),
    cover = [shapes[1][3], shapes[0][0]] as Ranked[],
    urls = Array.from({ length: CAPACITY }, (_, rank) => `r${rank}`)
  let read = 0
  const copied = createHostRankDelta(CAPACITY, urls, records),
    whole = createHostRankDelta(CAPACITY, urls, records)
  copied.place(pages, (packed) => (read++, pages.recordOf(packed)), cover)
  // A list that names no root: every record is read.
  const flat = {
    get length() {
      return pages.length
    },
  }
  whole.place(flat, pages.recordOf, cover)
  const agree = () => {
    for (let frame = 0; frame < 20; frame++) {
      const some = () => arenaList(Array.from({ length: below(9) }, () => below(pages.length)))
      const [shown, cut] = [some(), some()]
      const [a, b] = [copied, whole].map((ranks) => {
        const { held, heldCount } = ranks.retain(shown, cut)
        return countedList(held, heldCount)
      })
      assert.deepEqual(a, b)
      for (const list of [shown, cut]) list.ints.release()
    }
  }
  agree()
  for (const added of [
    [3, 3, 1, 1],
    [0, 2, 3],
  ]) {
    for (const at of added) roots.push({ pages: shapes[at] })
    postPackedBases(roots, placement)
    read = 0
    for (const ranks of [copied, whole]) ranks.layOut()
    const once = new Set(added.map((at) => shapes[at]))
    // Each primitive's records twice: its bundles counted, then its rows written.
    assert.equal(read, 2 * [...once].reduce((sum, { length }) => sum + length, 0))
    agree()
  }
  for (const ranks of [copied, whole]) ranks.release()
})
