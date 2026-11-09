// The roots a ray's filter or a selection names (`targetRoots.ts`): a loaded model's graph at one
// placement keeps that placement's rows, all of them or those hung under a node inside it, each
// row's anchor read once whatever the nodes; at a run of placements — a model's instances, one
// rank per copy — the rows of that run alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { PlacementOf } from '../../placement/rows/rows.ts'
import type { RootTarget, RowsUnder } from '../../api/query/types.ts'
import { appendTargetRoots } from './targetRoots.ts'
import type { RootsOwner } from './movedNode.ts'

/** A model's graph of two meshes, `arm` and `leg`, each drawn at the rows of `rows` placements:
 *  the roots arm 0, arm 1, …, then leg 0, leg 1, …, in that order. */
function layout(rows = 2) {
  const graph = new Object3D(),
    arm = new Object3D(),
    leg = new Object3D()
  graph.add(arm, leg)
  const armRows = { sources: Array.from({ length: rows }, () => arm) },
    legRows = { sources: Array.from({ length: rows }, () => leg) }
  const root = (rows: object, index: number) => ({ pages: [], placement: { rows, index } })
  const each = (placed: object) => Array.from({ length: rows }, (_, index) => root(placed, index))
  const selectionRoots = [...each(armRows), ...each(legRows)]
  const owner = { selectionRoots, rootIndex: { revision: 0 } } as unknown as RootsOwner
  // Each row hangs from the mesh it draws, every anchor read counted.
  const anchors = { read: 0 }
  const anchor = (at: PlacementOf) => (anchors.read++, at.rows.sources?.[at.index] ?? undefined)
  const under = (node: Object3D): RowsUnder => ({ node, anchor })
  return { owner, graph, keeps: under(arm), legs: under(leg), anchors }
}

/** The ranks `targets` name in `owner`, increasing. */
function named(owner: RootsOwner, targets: readonly RootTarget[]) {
  const out: number[] = []
  return out.slice(0, appendTargetRoots(owner, targets, out, 0)).sort((a, b) => a - b)
}

test('a node inside a loaded model names the rows hung under it, at its placement alone', () => {
  const { owner, graph, keeps, legs, anchors } = layout()
  assert.deepEqual(named(owner, [{ graph, placement: 1 }]), [1, 3], 'the placement whole')
  assert.deepEqual(named(owner, [{ graph, placement: 1, keeps }]), [1], 'its arm alone')
  assert.deepEqual(
    named(owner, [
      { graph, placement: 1, keeps },
      { graph, placement: 1 },
    ]),
    [1, 3],
    'named whole as well: whole',
  )
  anchors.read = 0
  assert.deepEqual(
    named(owner, [
      { graph, placement: 0, keeps },
      { graph, placement: 0, keeps: legs },
    ]),
    [0, 2],
    'two nodes: the rows of either',
  )
  assert.equal(anchors.read, 2, 'each row of the placement read once, whatever the nodes')
})

test('a graph named at a run of placements names the rows of that run alone, a node its own', () => {
  // Eight placements: arm rows 0 to 7, leg rows 8 to 15.
  const { owner, graph, keeps } = layout(8)
  const run = { graph, placement: 2, placements: 3 }
  assert.deepEqual(named(owner, [run]), [2, 3, 4, 10, 11, 12], 'each mesh at ranks 2 to 4')
  assert.deepEqual(named(owner, [{ graph, placement: 6 }]), [6, 14], 'a placement its own rows')
  assert.deepEqual(
    named(owner, [{ graph, placement: 0 }, run]),
    [0, 2, 3, 4, 8, 10, 11, 12],
    'a placement and a run of one graph named together',
  )
  assert.deepEqual(named(owner, [{ ...run, keeps }]), [2, 3, 4], 'a node inside every copy')
  assert.deepEqual(named(owner, [{ ...run, keeps }, run]), [2, 3, 4, 10, 11, 12], 'whole as well')
})
