// The roots a ray's filter or a selection names (`targetRoots.ts`): a loaded model's graph at one
// placement keeps that placement's rows, all of them or those its tests keep — a node inside it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { PlacementOf } from '../../placement/rows/rows.ts'
import type { RootTarget } from '../../api/query/types.ts'
import { appendTargetRoots } from './targetRoots.ts'
import type { RootsOwner } from './movedNode.ts'

/** A model's graph of two meshes, `arm` and `leg`, each drawn at two placements' rows: the roots
 *  arm 0, arm 1, leg 0, leg 1, in that order. */
function layout() {
  const graph = new Object3D(),
    arm = new Object3D(),
    leg = new Object3D()
  graph.add(arm, leg)
  const armRows = { sources: [arm, arm] },
    legRows = { sources: [leg, leg] }
  const root = (rows: object, index: number) => ({ pages: [], placement: { rows, index } })
  const selectionRoots = [root(armRows, 0), root(armRows, 1), root(legRows, 0), root(legRows, 1)]
  const owner = { selectionRoots, rootIndex: { revision: 0 } } as unknown as RootsOwner
  return { owner, graph, armRows }
}

/** The ranks `targets` name in `owner`, increasing. */
function named(owner: RootsOwner, targets: readonly RootTarget[]) {
  const out: number[] = []
  return out.slice(0, appendTargetRoots(owner, targets, out, 0)).sort((a, b) => a - b)
}

test('a node inside a loaded model names the rows its tests keep, at its placement alone', () => {
  const { owner, graph, armRows } = layout()
  const keeps = (at: PlacementOf) => at.rows === (armRows as unknown)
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
  const legs = (at: PlacementOf) => at.rows !== (armRows as unknown)
  assert.deepEqual(
    named(owner, [
      { graph, placement: 0, keeps },
      { graph, placement: 0, keeps: legs },
    ]),
    [0, 2],
    'two nodes: the rows of either',
  )
})
