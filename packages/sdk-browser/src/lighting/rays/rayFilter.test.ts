// What a ray's filter lists for the kernel (`rayFilterRanks`): a loaded model's graph at one
// placement names that placement's rows alone, as the world names the page's nodes (`placed`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { rayFilterRanks } from './rayFilter.ts'

/** The roots a filter is resolved over, as the session's layout holds them. */
const layoutOf = (selectionRoots: unknown[]) =>
  ({ selectionRoots, rootIndex: { revision: 0 } }) as unknown as Parameters<
    typeof rayFilterRanks
  >[0]

test('a filter naming a loaded model’s graph at one placement lists that placement’s rows alone', () => {
  // A graph whose mesh is drawn at one row per placement, and a host mesh the cells place, each
  // row its cell's placement: the graph at placement 1 lists the roots of placement 1 alone.
  const graph = new Object3D(),
    mesh = new Object3D(),
    host = new Object3D()
  const lone = new Object3D()
  graph.add(mesh, host, lone)
  const rows = { sources: [mesh, mesh] }
  const cells = [0, 1, 1].map((instance, node) => ({
    cell: 0,
    node,
    instance,
    hlod: 0,
    proxy: false,
  }))
  const selectionRoots = [
    { pages: [], placement: { rows, index: 0 } },
    { pages: [], placement: { rows, index: 1 } },
    ...[0, 1, 2].map((index) => ({
      pages: [{ drawSource: { node: host } }],
      placement: { rows: { cells }, index },
    })),
    // A mesh of the graph drawn with no row: placement 0's, as a hit on it names.
    { pages: [{ drawSource: { node: lone } }] },
  ]
  const layout = layoutOf(selectionRoots)
  assert.deepEqual(rayFilterRanks(layout, { objects: [{ graph, placement: 1 }] }), {
    ranks: [1, 3, 4],
    include: true,
  })
  assert.deepEqual(rayFilterRanks(layout, { skip: [{ graph, placement: 0 }] }), {
    ranks: [0, 2, 5],
    include: false,
  })
  const both = [0, 1].map((placement) => ({ graph, placement }))
  assert.deepEqual(rayFilterRanks(layout, { objects: both }).ranks, [0, 1, 2, 3, 4, 5])
  assert.deepEqual(rayFilterRanks(layout, { objects: [graph] }).ranks, [0, 1, 2, 3, 4, 5])
  // The page's group holding placement 1, named so by the world it lends (`placedTargets`).
  const actor = new Object3D()
  const placed = {
    of: (nodes: readonly Object3D[]) =>
      nodes.includes(actor) ? [...nodes, { graph, placement: 1 }] : nodes,
    revision: 0,
  }
  assert.deepEqual(rayFilterRanks(layout, { skip: [actor] }, placed), {
    ranks: [1, 3, 4],
    include: false,
  })
})
