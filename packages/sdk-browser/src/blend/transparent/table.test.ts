import test from 'node:test'
import assert from 'node:assert/strict'

import type { PageRec, ClusterRoot } from '../../geometry/selection/types.ts'

import type { BlendGpuItem } from '../state.ts'
import { createTransparentTable, TRANSPARENT_GROUP } from './table.ts'
import { evaluateTransparentCompaction } from './compactCpu.fixture.ts'
import {
  CULL_CHILD_COUNT as CHILDREN,
  CULL_FIRST_CHILD as FIRST_CHILD,
  CULL_FIRST_PAGE as FIRST_PAGE,
  CULL_PAGE_COUNT as PAGES,
  CULL_STRIDE,
} from '../../geometry/dag/types.ts'
import { lcgMaskedRandom } from '../../../../math/src/sequence/seeded.fixture.ts'
import type { PageMesh } from '../../geometry/pages/pageMesh.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { packedRenumbering, renumberingOf } from '../../placement/ranks/rankMap.ts'

const mesh = (name: string) => ({ name }) as unknown as PageMesh
// A placement is named by the world its root and its item read: here, one per mesh.
const rec = (node: PageMesh, id: number, sourceOrder: number, transparent = true) =>
  ({
    id,
    sourceOrder,
    transparent,
    drawSource: { node },
    triangles: 1,
  }) as unknown as PageRec

/** One primitive: its pages, and optionally the culling tree the cut walks them with. */
function root(pages: PageRec[], leaves?: number[][]): ClusterRoot<PageRec> {
  const world = pages[0]?.drawSource?.node
  if (!leaves) return { pages, world } as unknown as ClusterRoot<PageRec>
  // A root node over `leaves.length` leaves, each holding a contiguous run of pages.
  const nodes = new Float64Array((leaves.length + 1) * CULL_STRIDE)
  nodes[CHILDREN] = leaves.length
  nodes[FIRST_CHILD] = 1
  let first = 0
  for (let leaf = 0; leaf < leaves.length; leaf++) {
    const base = (leaf + 1) * CULL_STRIDE
    nodes[base + CHILDREN] = 0
    nodes[base + FIRST_PAGE] = first
    nodes[base + PAGES] = leaves[leaf].length
    first += leaves[leaf].length
  }
  return {
    pages,
    world,
    culling: { nodes, stride: CULL_STRIDE },
  } as unknown as ClusterRoot<PageRec>
}
const item = (node: PageMesh | undefined, paged: boolean, surface: object = { lit: true }) =>
  ({ drawSource: node && { node }, matrix: node, paged, surface }) as unknown as BlendGpuItem

/** A reproducible pseudo-random stream: the sweep below has to be the same on every run. */
const stream = lcgMaskedRandom

/** The order the culling walk emits a primitive's pages in — the one the CPU cut published. */
function walk(source: ClusterRoot<PageRec>) {
  const order: number[] = []
  const culling = source.culling
  if (!culling) return source.pages.map((_, index) => index)
  const stack = [0]
  while (stack.length) {
    const base = stack.pop()! * culling.stride,
      children = culling.nodes[base + CHILDREN]
    if (children > 0) {
      for (let child = 0; child < children; child++)
        stack.push(culling.nodes[base + FIRST_CHILD] + child)
      continue
    }
    for (let i = 0; i < culling.nodes[base + PAGES]; i++)
      order.push(culling.nodes[base + FIRST_PAGE] + i)
  }
  return order
}

/** What the CPU path did every image: keep this primitive's records in the order the cut emitted
 *  them, then sort them — stably — by the rank the source recorded. */
function cpuOrder(source: ClusterRoot<PageRec>, base: number, keep: ReadonlySet<number>) {
  return walk(source)
    .filter((index) => keep.has(base + index))
    .map((index, at) => ({ index, at }))
    .sort(
      (a, b) =>
        (source.pages[a.index].sourceOrder ?? source.pages[a.index].id) -
          (source.pages[b.index].sourceOrder ?? source.pages[b.index].id) || a.at - b.at,
    )
    .map((entry) => base + entry.index)
}

test('the table is the source draw order, the culling walk separating equal ranks', () => {
  const [a, b] = [mesh('a'), mesh('b')]
  // Two leaves; the walk pops the last-pushed first, so pages 2 and 3 are visited before 0 and 1.
  const ra = root(
    [rec(a, 0, 7), rec(a, 1, 7), rec(a, 2, 7), rec(a, 3, 4)],
    [
      [0, 1],
      [2, 3],
    ],
  )
  const rb = root([rec(b, 4, 2), rec(b, 5, 1)])
  const packed = [...ra.pages, ...rb.pages]
  const table = createTransparentTable([ra, rb], packed, [item(a, true), item(b, true)])
  assert.deepEqual([...table.itemRanges], [0, 4, TRANSPARENT_GROUP, 2])
  // Rank 4 first, then the three that share rank 7 in the order the walk reaches them.
  assert.deepEqual([...table.entries.subarray(0, 4)], [3, 2, 0, 1])
  assert.deepEqual([...table.entries.subarray(TRANSPARENT_GROUP, TRANSPARENT_GROUP + 2)], [5, 4])
  assert.equal(table.entryOf(3), 0)
  assert.equal(table.maxVertexWords, 3)
})

test('the table counts the items lit from the translucency lighting volume as they join it', () => {
  const [a, b] = [mesh('a'), mesh('b')]
  const ra = root([rec(a, 0, 7)]),
    rb = root([rec(b, 1, 2)])
  const lit = { lit: true, translucencyLighting: 'volume', blending: 'normal' }
  const table = createTransparentTable([ra], [...ra.pages, ...rb.pages], [item(a, true, lit)])
  assert.equal(table.volumeReaders, 1)
  table.append([rb], ra.pages.length, [item(b, true, { ...lit, translucencyLighting: 'forward' })])
  assert.equal(table.volumeReaders, 1, 'a forward item reads none')
  assert.equal(table.pagedItems.length, 2)
})

test('the compaction keeps the table order and nothing else, on every subset', () => {
  const next = stream(20260915)
  for (let trial = 0; trial < 150; trial++) {
    const roots: Array<ClusterRoot<PageRec>> = []
    const bases: number[] = []
    const meshes: PageMesh[] = []
    const packed: PageRec[] = []
    for (let m = 0; m < 3; m++) {
      const source = mesh(`m${m}`)
      const count = 1 + Math.floor(next() * 40)
      const pages = Array.from({ length: count }, (_, index) =>
        rec(source, packed.length + index, Math.floor(next() * 8)),
      )
      const leaves: number[][] = []
      for (let at = 0; at < count;) {
        const run = 1 + Math.floor(next() * 6)
        leaves.push(Array.from({ length: Math.min(run, count - at) }, (_, k) => at + k))
        at += run
      }
      const built = root(pages, next() < 0.75 ? leaves : undefined)
      bases.push(packed.length)
      appendAll(packed, pages)
      roots.push(built)
      meshes.push(source)
    }
    const table = createTransparentTable(
      roots,
      packed,
      meshes.map((source) => item(source, true)),
    )
    const keep = new Set<number>()
    for (let page = 0; page < packed.length; page++) if (next() < 0.5) keep.add(page)
    const result = evaluateTransparentCompaction({
      entries: table.entries,
      itemRanges: table.itemRanges,
      entryCount: table.length,
      itemCount: table.pagedItems.length,
      vertexCount: table.maxVertexWords,
      selected: (cluster) => keep.has(cluster),
    })
    for (let index = 0; index < roots.length; index++) {
      const start = table.itemRanges[index * 2],
        drawn = result.indirect[index * 4 + 1]
      const got = [...result.instances.subarray(start, start + drawn)].map(
        (entry) => table.pageOfEntry[entry],
      )
      assert.deepEqual(got, cpuOrder(roots[index], bases[index], keep), `essai ${trial}/${index}`)
      assert.equal(result.indirect[index * 4], table.maxVertexWords)
    }
  }
})

test('a compaction of the ranks makes the table an open of what stays makes, each span with its entry', () => {
  const [a, b, c] = [mesh('a'), mesh('b'), mesh('c')]
  const ra = root([rec(a, 0, 7), rec(a, 1, 4)]),
    rb = root([rec(b, 2, 2), rec(b, 3, 1), rec(b, 4, 0)]),
    rc = root([rec(c, 5, 3)])
  const items = [item(a, true), item(b, true), item(c, true)]
  const table = createTransparentTable([ra, rb, rc], [...ra.pages, ...rb.pages, ...rc.pages], items)
  // Each entry's span names the page it draws, as the pool gives it.
  for (let entry = 0; entry < table.length; entry++)
    table.spans[entry * 4] = table.pageOfEntry[entry] + 100
  const before = table.length
  // The second root and its item let go: its three pages leave the packed ones.
  const roots = renumberingOf(3, (old) => old !== 1)
  table.renumber(
    roots,
    packedRenumbering(roots, [0, 2, 5], (old) => [2, 3, 1][old], 6),
  )
  const open = createTransparentTable(
    [ra, rc],
    [...ra.pages, ...rc.pages],
    [item(a, true), item(c, true)],
  )
  const { length } = open
  assert.equal(table.length, length)
  assert.deepEqual([...table.entries.subarray(0, length)], [...open.entries.subarray(0, length)])
  assert.deepEqual([...table.itemRanges.subarray(0, 4)], [...open.itemRanges.subarray(0, 4)])
  assert.deepEqual(
    [0, 1, 2].map(table.entryOf),
    [0, 1, 2].map(open.entryOf),
    'each page’s entry at its new rank',
  )
  assert.deepEqual(table.pagedItems, [items[0], items[2]])
  assert.equal(items[2].pagedIndex, 1)
  for (let entry = 0; entry < length; entry++) {
    const page = table.pageOfEntry[entry]
    assert.equal(table.spans[entry * 4], page < 0 ? 0 : (page < 2 ? page : page + 3) + 100)
  }
  assert.ok(table.entries.subarray(length, before).every((page) => page === NO_INDEX))
})
