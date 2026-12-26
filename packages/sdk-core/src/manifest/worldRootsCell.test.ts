// A world DAG of versions 36 to 40 cut by HLOD cell gives every record back once, in a cell that
// names nothing outside itself (`worldRootsCell.ts`); a record of two cells is refused.
import test from 'node:test'
import assert from 'node:assert/strict'
import { appendAll } from '../../../math/src/sequence/lists.ts'
import { EngineError } from '../contracts/cache.ts'
import { WORLD_ROOTS_ROW_BYTES } from '../contracts/writtenFormats.ts'
import { cellWorld } from '../../../sdk-browser/src/geometry/hlod/cellWorld.fixture.ts'
import { cutWorldRoots, type WorldRootsCell } from './worldRootsCell.ts'
import { encodeWorldRoots, encodeWorldRootsDag } from './worldRootsRecords.fixture.ts'
import { readWorldRootsDag } from './worldRootsDag.fixture.ts'
import { readWorldRoots } from './worldRootsTable.ts'

/** A cluster's and a group's columns, stated here again: where each number of a record lies. */
const C = {
  ...{ words: 12, level: 0, triangles: 1, material: 2, bundle: 3, offset: 4, page: 5 },
  ...{ measures: 16, lodError: 0, parentError: 1, sphere: 2, parentSphere: 6, min: 10, max: 13 },
}
const G = { words: 5, level: 0, children: 1, outputs: 3, measures: 5 }

type World = ReturnType<typeof cellWorld>

/** `world` encoded, read and cut, as an old cache's bytes are. */
function cut({ spec, ...dag }: World) {
  const table = readWorldRoots(encodeWorldRoots(spec)),
    bytes = encodeWorldRootsDag(dag, spec.version)
  const cells = cutWorldRoots(table, bytes)
  return { table, dag: readWorldRootsDag(bytes), cells }
}

/** The world cluster rank of each cluster of `cell`, by its page's place in the binary. */
function worldRanks(cell: WorldRootsCell, { table, dag }: ReturnType<typeof cut>) {
  const rankAt = new Map(
    dag.clusters.map(({ bundle, offset }, rank) => [table.bundles[bundle].offset + offset, rank]),
  )
  return Array.from({ length: cell.clusters.count }, (_, k) => {
    const words = cell.clusters.words.subarray(C.words * k)
    return rankAt.get(cell.bundles[words[C.bundle]].offset + words[C.offset])!
  })
}

/** Cluster `k` of `cell` as the world's record of rank `cluster` states it, in cell `hlod`. */
function clusterOf(cell: WorldRootsCell, k: number, [cluster, bundle, hlod]: number[]) {
  const words = cell.clusters.words.subarray(C.words * k, C.words * (k + 1)),
    m = [...cell.clusters.measures.subarray(C.measures * k, C.measures * (k + 1))]
  const [bytes, vertexCount, indexCount, flags, uncompressedBytes, residentBytes, residentOffset] =
    words.subarray(C.page)
  const root = Number.isNaN(m[C.parentError])
  return {
    ...{ cluster, bundle, hlod, level: words[C.level], triangles: words[C.triangles] },
    ...{ material: words[C.material], offset: words[C.offset], lodError: m[C.lodError] },
    ...{ parentError: root ? null : m[C.parentError], sphere: m.slice(C.sphere, C.sphere + 4) },
    parentSphere: root ? null : m.slice(C.parentSphere, C.parentSphere + 4),
    ...{ min: m.slice(C.min, C.min + 3), max: m.slice(C.max, C.max + 3) },
    page: {
      ...{ bytes, vertexCount, indexCount, flags, uncompressedBytes },
      ...{ residentBytes, residentOffset },
    },
  }
}

/** Group `g` of `cell`, its members by their world ranks `ranks`. */
function groupOf({ groups }: WorldRootsCell, g: number, ranks: number[]) {
  const words = groups.words.subarray(G.words * g),
    [error, ...sphere] = groups.measures.subarray(G.measures * g, G.measures * (g + 1))
  const named = (at: number) =>
    Array.from(groups.members.subarray(words[at], words[at] + words[at + 1]), (k) => {
      assert.ok(k < ranks.length, 'a member of the cell')
      return ranks[k]
    })
  const [children, outputs] = [named(G.children), named(G.outputs)]
  return { level: words[G.level], error, sphere, children, outputs }
}

for (const mixed of [false, true])
  test(`every record comes back once, ${mixed ? 'the cells’ ranks by turns' : 'cell after cell'}`, () => {
    const world = cut(cellWorld(mixed)),
      { table, dag, cells } = world
    assert.equal(cells.count, table.hlod.length)
    const clusters: unknown[] = [],
      groups: unknown[] = [],
      bundles: number[] = []
    for (let c = 0; c < cells.count; c++) {
      const cell = cells.at(c),
        ranks = worldRanks(cell, world)
      const bundleRank = cell.bundles.map(({ offset, sha256 }) =>
        table.bundles.findIndex((b) => b.offset === offset && b.sha256 === sha256),
      )
      assert.deepEqual(
        [...ranks].sort((a, b) => a - b),
        ranks,
        'in the world’s order',
      )
      ranks.forEach((rank, k) => {
        const bundle = bundleRank[cell.clusters.words[C.words * k + C.bundle]]
        clusters[rank] = clusterOf(cell, k, [rank, bundle, c])
      })
      for (let g = 0; g < cell.groups.count; g++) groups.push(groupOf(cell, g, ranks))
      cell.bundles.forEach((bundle, k) => {
        const dependencies = bundle.dependencies.map((at) => bundleRank[at])
        assert.deepEqual({ ...bundle, dependencies }, table.bundles[bundleRank[k]])
      })
      appendAll(bundles, bundleRank)
      assert.deepEqual(
        cell.roots.map((at) => bundleRank[at]),
        table.hlod[c],
      )
    }
    assert.deepEqual(clusters, dag.clusters)
    const byOutput = (list: unknown[]) =>
      (list as typeof dag.groups).toSorted((a, b) => a.outputs[0] - b.outputs[0])
    assert.deepEqual(byOutput(groups), byOutput(dag.groups))
    assert.deepEqual(
      bundles.toSorted(),
      table.bundles.map((_, at) => at),
    )
  })

test('each cell’s nodes cover its clusters once, from a root that bounds them', () => {
  for (const mixed of [false, true]) {
    const { cells } = cut(cellWorld(mixed))
    for (let c = 0; c < cells.count; c++) {
      const { nodes, clusters } = cells.at(c),
        covered = new Uint8Array(clusters.count)
      const node = (at: number) => nodes.subarray(16 * at, 16 * (at + 1))
      const visit = (
        at: number,
        [min, max, ceil, floor]: [number[], number[], number, number],
        parent?: Float64Array,
      ) => {
        const n = node(at)
        for (let a = 0; a < 3; a++) assert.ok(n[a] >= min[a] && n[3 + a] <= max[a], 'in its parent')
        if (parent) {
          const gap = Math.hypot(n[6] - parent[6], n[7] - parent[7], n[8] - parent[8])
          assert.ok(gap + n[9] <= parent[9] + 1e-6, 'its ball in its parent’s')
        }
        assert.ok(n[11] >= floor && (ceil < 0 || (n[10] >= 0 && n[10] <= ceil)), 'errors bounded')
        const under = [[...n.subarray(0, 3)], [...n.subarray(3, 6)], n[10], n[11]] as Parameters<
          typeof visit
        >[1]
        assert.ok(n[13] <= 4, 'four children at most')
        for (let k = 0; k < n[13]; k++) {
          assert.ok(n[12] + k > at, 'after its parent')
          visit(n[12] + k, under, n)
        }
        for (let k = 0; !n[13] && k < n[15]; k++) covered[n[14] + k]++
      }
      if (clusters.count) visit(0, [[-1e9, -1e9, -1e9], [1e9, 1e9, 1e9], -1, 0])
      assert.deepEqual([...covered], Array(clusters.count).fill(1), `cell ${c}`)
      // As the compiler bounds them (`hlod/chain/refusals.rs`), and one empty node for no cluster.
      assert.ok(nodes.length / 16 <= Math.max(1, 3 * clusters.count - 1))
    }
  }
})

test('a cell of rows alone holds their bundle and no cluster; one without an actor, nothing', () => {
  const { cells } = cut(cellWorld())
  const rows = cells.at(2)
  assert.deepEqual(rows.rows, { bundle: 0, count: 5 })
  assert.deepEqual([rows.bundles.length, rows.bundles[0].bytes], [1, 5 * WORLD_ROOTS_ROW_BYTES])
  const none = cells.at(3)
  for (const cell of [rows, none])
    assert.deepEqual([cell.clusters.count, cell.groups.count, cell.nodes.length], [0, 0, 0])
  assert.deepEqual([none.bundles, none.roots, none.rows], [[], [], { bundle: -1, count: 0 }])
})

test('a cell names the objects it holds', () => {
  const world = cellWorld()
  world.spec.worldActors = ['west', 'east']
  world.spec.objects = {
    nodeStart: Uint32Array.of(0, 2, 2, 3, 3),
    nodes: Uint32Array.of(4, 9, 6),
    actorStart: Uint32Array.of(0, 1, 1, 2, 2),
    actors: Uint32Array.of(1, 0),
  }
  const { cells } = cut(world)
  assert.deepEqual([...cells.at(0).objects], [4, 9])
  assert.deepEqual([...cells.at(2).objects], [6])
})

test('a record that reaches two cells, or none, is refused by name', () => {
  const inCell = ({ clusters }: World, cell: number) => clusters.findIndex((c) => c.hlod === cell)
  const nodeWith = ({ culling }: World, inner: boolean) =>
    culling.nodes.findIndex((_, at) => at % 16 === 13 && culling.nodes[at] > 0 === inner) - 13
  const broken: [RegExp, (world: World) => void][] = [
    [/group 0 spans HLOD cells/, (w) => w.groups[0].children.push(inCell(w, 1))],
    [/group 0 spans HLOD cells/, (w) => w.groups[0].outputs.push(inCell(w, 1))],
    [/group 0 names no cluster/, (w) => Object.assign(w.groups[0], { children: [], outputs: [] })],
    [/group 0 names cluster/, (w) => w.groups[0].children.push(w.clusters.length)],
    [/cluster 0 in HLOD cell 4 of 4/, (w) => (w.clusters[0].hlod = 4)],
    [/bundle \d spans HLOD cells/, (w) => (w.clusters[0].bundle = w.clusters.at(-1)!.bundle)],
    [/bundle 9 of 5/, (w) => (w.clusters[0].bundle = 9)],
    [/bundle 0 spans HLOD cells 0 and 3/, (w) => Object.assign(w.spec.hlod, { 3: [0] })],
    [/bundle 1 needs bundle 2 of another/, (w) => w.spec.bundles[1].dependencies.push(2)],
    [/bundle 0 holds 2 clusters, not 3/, (w) => w.spec.bundles[0].count++],
    [
      /bundle 4 in no HLOD cell/,
      (w) => {
        Object.assign(w.spec.hlod, { 2: [] })
        w.spec.rows.bundle[2] = -1
        w.spec.rows.count[2] = 0
      },
    ],
    [/cluster \d+ under two culling nodes/, (w) => w.culling.nodes[nodeWith(w, false) + 15]++],
    [/culling node 0 before its parent/, (w) => (w.culling.nodes[12] = 0)],
    [/culling node \d+ range/, (w) => (w.culling.nodes[nodeWith(w, true) + 13] = 1e6)],
    [/culling node \d+ range/, (w) => (w.culling.nodes[nodeWith(w, false) + 15] = 0)],
    [/culling node \d+ has no parent/, (w) => w.culling.nodes[13]--],
  ]
  for (const [message, breaks] of broken) {
    const world = cellWorld()
    breaks(world)
    assert.throws(
      () => cut(world),
      (error: unknown) =>
        error instanceof EngineError &&
        error.code === 'INVALID_CACHE' &&
        message.test(error.message),
      String(message),
    )
  }
})

test('a leaf over two cells is refused', () => {
  const world = cellWorld()
  // One leaf over every cluster: the whole world under one node.
  const root = world.culling.nodes.slice(0, 16)
  root.splice(12, 4, 0, 0, 0, world.clusters.length)
  world.culling = { stride: 16, count: 1, nodes: root }
  assert.throws(() => cut(world), /culling leaf 0 spans HLOD cells/)
})
