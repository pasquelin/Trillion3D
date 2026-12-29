// A root that joins thousands (`webgpuGrownCut.ts`, `joinRoots`): the tables it enters read it alone, and hold what a table made
// again over every root would.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { ClusterRoot } from '../geometry/selection/types.ts'
import {
  appendPackedBases,
  postPackedBases,
  rootOfPacked,
} from '../geometry/selection/placements.ts'
import type { PlacementRows } from './rows/rows.ts'
import { forgetRowRoots, joinRowRoots, rootRankOfRow, rootsOfRows } from './update.ts'

const COUNT = 5000

/** `count` roots of one to three pages, each at its row of `rows`, and how many times one of the first `COUNT` was read. */
function rooted(count: number, rows: PlacementRows) {
  const read = { count: 0 }
  const rootAt = (rank: number) => {
    const told = <T>(value: T) => (read.count += Number(rank < COUNT)) >= 0 && value
    const pages = Array.from({ length: 1 + (rank % 3) })
    return Object.defineProperties(
      {},
      {
        pages: { get: () => told(pages) },
        placement: { get: () => told({ rows, index: rank }) },
      },
    ) as ClusterRoot<unknown>
  }
  return { read, rootAt, roots: Array.from({ length: count }, (_, rank) => rootAt(rank)) }
}

test('the packed bases of roots that join are those of a list posted whole, none of the others read', () => {
  const { read, roots, rootAt } = rooted(COUNT, {} as PlacementRows)
  const index = postPackedBases(roots)
  rootOfPacked(index, 0)
  read.count = 0
  for (let rank = COUNT; rank < COUNT + 40; rank++) {
    roots.push(rootAt(rank))
    appendPackedBases(roots, rank, index)
  }
  assert.equal(read.count, 0)
  const whole = postPackedBases([...roots])
  assert.deepEqual(index.baseOfRoot, whole.baseOfRoot)
  assert.equal(index.packedCount, whole.packedCount)
  for (let page = 0; page <= whole.packedCount; page++)
    assert.equal(rootOfPacked(index, page), rootOfPacked(whole, page))
})

test('the rows of roots that join are read behind the others’, none of those read again', () => {
  const rows = {} as PlacementRows
  const { read, roots, rootAt } = rooted(COUNT, rows)
  assert.equal(rootRankOfRow(roots, rows, 7), 7)
  read.count = 0
  roots.push(rootAt(COUNT))
  joinRowRoots(roots, COUNT)
  assert.equal(rootRankOfRow(roots, rows, COUNT), COUNT)
  assert.equal(read.count, 0)
  const joined = rootsOfRows(roots, rows)
  forgetRowRoots(roots)
  assert.deepEqual(
    joined.map(({ rank }) => rank),
    rootsOfRows(roots, rows).map(({ rank }) => rank),
  )
})
