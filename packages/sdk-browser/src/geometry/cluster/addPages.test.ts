// The pages a growth brings, named to the residency pass (`ClusterState.addPages`): those the pass
// has something to read of, never every page of every placement (#1606). A world made by code joins
// thousands of placements of a mesh of thousands of pages, its coarse roots alone in the pool:
// naming each page of each took seconds of the main thread a join.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PageRec } from '../selection/types.ts'
import { createPackedPages } from '../selection/catalogue.ts'
import { postPackedBases } from '../selection/placements.ts'
import { createPackedInstances } from '../rows/instances.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { createClusterState } from './clusterState.ts'
import { renumberingOf } from '../../placement/ranks/rankMap.ts'

/** A primitive of `count` pages, each its own address. */
const primitive = (name: string, count: number) =>
  Array.from(
    { length: count },
    (_, i) => ({ url: `${name}${i}`, geometryPage: { url: `${name}${i}` } }) as unknown as PageRec,
  )

/** A session of `roots`, the addresses of `pool` in a slot, that `joined` grew by `added`: the packed
 *  pages named, and how often a slot was read. */
function join(added: PageRec[][], pool: string[], refused: string[] = [], unseated: number[] = []) {
  const roots = [{ pages: primitive('old', 3) }],
    placement = postPackedBases(roots),
    slots = { read: 0 }
  const clusters = createClusterState(
    createPackedPages(roots, placement),
    createPackedInstances(roots, placement),
    (address) => (slots.read++, pool.some((held) => address.includes(held)) ? 0 : -1),
  )
  const first = placement.packedCount,
    joined = added.map((pages) => ({ pages }))
  appendAll(roots, joined)
  postPackedBases(roots, placement)
  clusters.addPages(first, joined, {
    seated: (i) => !unseated.includes(i),
    refused: (rec) => refused.includes(rec.url),
  })
  const { pages, count } = clusters.touched
  return { named: Array.from(pages).slice(0, count), reads: slots.read, clusters }
}

test('a join names the pages in the pool once a primitive, whatever its placements, and no other', () => {
  const pages = primitive('mesh', 1000)
  const { named, reads } = join(Array(50).fill(pages), ['mesh999'])
  assert.deepEqual(named, [3 + 999])
  assert.equal(
    reads,
    1000,
    'the pool is read once a page of the primitive, whatever its placements',
  )
})

test('a page given up for good is named, so the cut reads it refused', () => {
  const { named } = join([primitive('a', 4), primitive('b', 4)], ['a1'], ['b2'])
  assert.deepEqual(named, [3 + 1, 3 + 4 + 2])
})

test('a root out of the slots of the cut is asked nothing: its pages are named as it takes one', () => {
  const { named } = join([primitive('a', 4), primitive('b', 4)], ['a1', 'b1'], [], [0])
  assert.deepEqual(named, [3 + 4 + 1])
})

test('a page that arrives after the join is named once for every placement that joined', () => {
  const pages = primitive('mesh', 10)
  const { clusters } = join([pages, pages], [])
  assert.equal(clusters.touched.count, 0)
  clusters.instances.eachPrimitive(pages[7].url, clusters.touchPage)
  clusters.touchPage(3 + 10 + 7)
  assert.deepEqual(Array.from(clusters.touched.pages).slice(0, clusters.touched.count), [3 + 7])
})

test('a page given up for good keeps its flag at the rank a compaction gives it, and hands it to none', () => {
  // Pages 0 to 2 leave: 5, given up, is ranked 2 now, and the rank 5 it had is a page's that joins.
  const { clusters } = join([primitive('a', 4)], [])
  clusters.setRefusedFlag(1, 1)
  clusters.setRefusedFlag(5, 1)
  clusters.renumberPages(renumberingOf(7, (old) => old >= 3))
  const up = Array.from({ length: 7 }, (_, page) => clusters.refusedFlag(page))
  assert.deepEqual(up, [0, 0, 1, 0, 0, 0, 0])
})
