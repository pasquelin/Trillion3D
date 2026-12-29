// The residency is held once a page of a primitive, whatever its placements (#1606): a page that
// arrives under two thousand placements is one flag, one name in the journal and one record, and the
// cut still counts each of its copies. Held a placement, a dense mesh's arrival took seconds.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PageRec } from '../selection/types.ts'
import { createPackedPages } from '../selection/catalogue.ts'
import { postPackedBases } from '../selection/placements.ts'
import { createPackedInstances } from '../rows/instances.ts'
import { pageAddress } from '../rows/page/pageSlots.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { renumberingOf } from '../../placement/ranks/rankMap.ts'
import { CLUSTER_INFO_WORDS } from '../dag/info/clusterInfoLayout.ts'
import { createClusterState, shadowCasterCount } from './clusterState.ts'
import { residencyOf } from './clusterResidency.fixture.ts'

const PLACED = 2000
const mesh = (name: string) =>
  Array.from(
    { length: 4 },
    (_, i) =>
      ({
        url: `${name}${i}`,
        geometryPage: { url: `${name}${i}` },
        attributes: {},
        material: {},
      }) as unknown as PageRec,
  )

/** `PLACED` placements of one mesh, page 2 of it in the pool, and what the pass wrote. */
function crowd() {
  const pages = mesh('m'),
    roots = Array.from({ length: PLACED }, () => ({ pages })),
    placement = postPackedBases(roots),
    packed = createPackedPages(roots, placement),
    pool = new Set<string>()
  const clusters = createClusterState(packed, createPackedInstances(roots, placement), (address) =>
    pool.has(address) ? 0 : -1,
  )
  let written = 0
  const residency = residencyOf(packed as unknown as PageRec[], clusters, () => {
    written++
    return { words: new Uint32Array(CLUSTER_INFO_WORDS), classKey: 0, clocks: 0 }
  })
  const move = (held: boolean) => {
    const address = pageAddress(pages[2])
    if (held) pool.add(address)
    else pool.delete(address)
    clusters.instances.eachPrimitive(address, clusters.touchPage)
    const named = clusters.touched.count
    residency.sync()
    return named
  }
  return { pages, roots, placement, clusters, move, written: () => written }
}

test('a page under two thousand placements arrives as one name, one flag and one record', () => {
  const { clusters, move, written } = crowd()
  assert.equal(move(true), 1, 'named once')
  assert.equal(written(), 1, 'its record written once')
  assert.equal(clusters.residentPages().count, 1, 'one flag held')
  for (const copy of [0, 1, PLACED - 1]) {
    assert.equal(clusters.residentFlag(copy * 4 + 2), 1, `copy ${copy} reads it`)
    assert.equal(clusters.residentFlag(copy * 4 + 1), 0)
  }
  assert.equal(clusters.candidateCount, PLACED, 'the cut may draw every copy')
  assert.equal(shadowCasterCount(clusters), PLACED)
  assert.equal(move(false), 1)
  assert.equal(clusters.residentFlag(6), 0)
  assert.equal(clusters.candidateCount + shadowCasterCount(clusters), 0, 'and lets every copy go')
})

test('copies that join a mesh already in the pool are counted, and read its flags', () => {
  const { pages, roots, placement, clusters, move } = crowd()
  move(true)
  const first = placement.packedCount,
    joined = [{ pages }, { pages }]
  appendAll(roots, joined)
  postPackedBases(roots, placement)
  clusters.addPages(first, joined, { seated: () => true, refused: () => false })
  assert.equal(clusters.residentFlag(first + 4 + 2), 1)
  assert.equal(clusters.candidateCount, PLACED + 2)
})

test('a mesh whose first copy leaves keeps its flags at the first that stays', () => {
  const { roots, placement, clusters, move } = crowd()
  move(true)
  const count = placement.packedCount
  clusters.renumberPages(renumberingOf(count, (old) => old >= 4))
  roots.shift()
  postPackedBases(roots, placement)
  clusters.rebuild()
  assert.equal(clusters.residentFlag(2), 1)
  assert.equal(clusters.residentFlag(6), 1)
  assert.equal(clusters.residentPages().count, 1)
  assert.equal(clusters.candidateCount, PLACED - 1, 'the copy let go is counted no more')
})
