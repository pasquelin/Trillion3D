// The group above an instance's root written again on a placement whose node already holds it — as
// every adoption of a cut writes every root's — is read from that node: no key made, no table of
// the groups looked up, nothing written. A group changed still lands on its own node.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { mockDagDevice } from '../selection/selection.fixture.ts'
import { createGpuDagSelection } from '../selection/selection.ts'
import { packDagSelection } from '../pack/pack.ts'
import { dagRootCounts } from '../pack/packCapacity.ts'
import { placementField } from '../placement/placementTree.fixture.ts'
import { hostStretches } from '../hostStretches.fixture.ts'
import { createSelectionUniforms } from '../../../gpu/core/selection.ts'

/** The groups' table, counting what reads it. */
class CountedNodes extends Map<string, number> {
  reads = 0
  override get(key: string) {
    this.reads++
    return super.get(key)
  }
  override has(key: string) {
    this.reads++
    return super.has(key)
  }
}

test('the group a placement already names is read from its node, the table of groups left alone', async () => {
  installGpuGlobals()
  const roots = placementField(4, 6),
    packed = packDagSelection(roots, { ...dagRootCounts(roots), ahead: true })
  const { device, rows, nodes } = mockDagDevice(packed)
  const selection = (await createGpuDagSelection(device, packed, { roots: hostStretches(packed) }))!
  const first = packed.live!.nodes,
    parent = { error: 6.5, sphere: [1.25, -2, 3, 40] as const }
  assert.equal(selection.rootParentWorld(4, parent), true)
  selection.dispatch(createSelectionUniforms())
  const counted = new CountedNodes(packed.parentNodes)
  packed.parentNodes = counted
  const earlier = { rows: rows().length, nodes: nodes().length }
  // The same group, and one that differs from it only past single precision.
  assert.equal(selection.rootParentWorld(4, parent), true)
  assert.equal(
    selection.rootParentWorld(4, { error: 6.5 + 1e-12, sphere: [1.25, -2, 3, 40] }),
    true,
  )
  selection.dispatch(createSelectionUniforms())
  assert.equal(counted.reads, 0, 'no lookup')
  assert.equal(rows().length, earlier.rows, 'no frame word written')
  assert.equal(nodes().length, earlier.nodes, 'no node sent')
  assert.equal(packed.parentNode![4], first)
  // Another group: its own node, behind the first.
  assert.equal(selection.rootParentWorld(4, { error: 7, sphere: [1.25, -2, 3, 40] }), true)
  assert.ok(counted.reads > 0)
  assert.equal(packed.parentNode![4], first + 1)
  assert.equal(packed.live!.nodes, first + 2)
  assert.ok(nodes().length > earlier.nodes, 'its node sent')
})
