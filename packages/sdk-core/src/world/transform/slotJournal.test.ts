// The journals of node slots (`slotJournal.ts`): the world matrices recalculated, the contents
// written and the nodes destroyed each named by their slot, in order, a reader left behind the ring
// told to read all; and the sets that count their changes (`RevisedSet`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSlotJournal, noteSlot, slotsNotedSince } from './slotJournal.ts'
import { nodesMovedSince, worldMoves } from './update.ts'
import {
  contentWrites,
  contentsWrittenSince,
  nodeWrites,
  nodesWrittenSince,
} from '../../scene/core/nodeEdits.ts'
import { Object3D } from '../object/object3d.ts'
import { Mesh } from '../object/mesh.ts'
import { InstancedMesh } from '../object/instancedMesh.ts'
import { Matrix4 } from '../math/matrix4.ts'
import { material } from '../material/index.ts'
import * as geometry from '../geometry/basic.ts'
import { RevisedSet } from '../../runtime/revisedSet.ts'

/** The slots `since` names from count `from`, or `null` once the ring lost one. */
function named(since: typeof nodesMovedSince, from: number) {
  const slots: number[] = []
  return since(from, (slot) => slots.push(slot)) ? slots : null
}

test('a journal names its slots in order, and a reader the ring left behind is told to read all', () => {
  const journal = createSlotJournal(4)
  for (const slot of [5, 6, 7]) noteSlot(journal, slot)
  const read: number[] = []
  assert.equal(
    slotsNotedSince(journal, 1, (slot) => read.push(slot)),
    true,
  )
  assert.deepEqual(read, [6, 7])
  for (const slot of [8, 9]) noteSlot(journal, slot)
  assert.equal(
    slotsNotedSince(journal, 0, () => {}),
    false,
    'its first slot overwritten',
  )
  assert.equal(
    slotsNotedSince(journal, 1, () => {}),
    true,
  )
})

test('a world matrix recalculated names its node, and its subtree, a still one none', () => {
  const root = new Object3D(),
    child = new Object3D(),
    still = new Object3D()
  root.add(child)
  root.updateMatrixWorld()
  still.updateMatrixWorld()
  let from = worldMoves()
  root.updateMatrixWorld()
  still.updateMatrixWorld()
  assert.deepEqual(named(nodesMovedSince, from), [], 'nothing moved: nothing named')
  from = worldMoves()
  root.position.x = 2
  root.updateMatrixWorld()
  assert.deepEqual(named(nodesMovedSince, from), [root.index, child.index])
})

test("a mesh's content written names it: a material or a geometry worn written or replaced, its copies written", () => {
  const link = { pose() {}, posed() {}, structure() {}, content() {} }
  const root = new Object3D()
  root._link = link
  const paint = material.meshStandard({}),
    mesh = new Mesh(geometry.box(1, 1, 1), paint),
    copies = new InstancedMesh(geometry.box(1, 1, 1), material.meshStandard({}), 2)
  root.add(mesh, copies)
  const writes: [string, () => void, Object3D][] = [
    ['a material written', () => (paint.roughness = 0.25), mesh],
    ['a material replaced', () => (mesh.material = material.meshStandard({})), mesh],
    ['a geometry written', () => (mesh.geometry.attributes.position.needsUpdate = true), mesh],
    ['a geometry replaced', () => (mesh.geometry = geometry.box(2, 1, 1)), mesh],
    ['a copy placed', () => copies.setMatrixAt(0, new Matrix4()), copies],
    ['the copies counted', () => (copies.count = 1), copies],
    ['a copy hidden', () => copies.setVisibleAt(1, false), copies],
    ['the copies written by hand', () => (copies.instanceMatrix.needsUpdate = true), copies],
  ]
  for (const [what, write, node] of writes) {
    const from = contentWrites()
    write()
    assert.ok(named(contentsWrittenSince, from)?.includes(node.index), what)
  }
})

test('a node destroyed names each node of its subtree as it goes', () => {
  const root = new Object3D(),
    group = new Object3D(),
    leaf = new Object3D()
  root.add(group)
  group.add(leaf)
  const slots = [group.index, leaf.index]
  const from = nodeWrites()
  group.destroy()
  const read: number[] = []
  assert.equal(
    nodesWrittenSince(from, (slot) => read.push(slot)),
    true,
  )
  for (const slot of slots) assert.ok(read.includes(slot))
})

test('a revised set counts its changes of members alone', () => {
  const set = new RevisedSet<number>()
  set.add(1).add(2).add(2)
  assert.equal(set.revision, 2)
  set.delete(3)
  set.delete(1)
  assert.equal(set.revision, 3)
  set.clear()
  set.clear()
  assert.equal(set.revision, 4)
  assert.deepEqual([...set], [])
})
