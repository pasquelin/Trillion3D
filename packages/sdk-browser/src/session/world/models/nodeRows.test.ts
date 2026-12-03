// A node of a placed model's file places the rows hung under it — its meshes', and those its
// partition's cells hang under it —, each placement its own: what a ray's filter names of it and
// what it hides with its subtree (`nodeRows.ts`).
import '../../../wasm/sdkWasm.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group, Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import type { PlacementOf } from '../../../placement/rows/rows.ts'
import type { RowsUnder } from '../../../api/query/types.ts'
import type { RowCell } from '../../../geometry/partition/rowCells.ts'
import { LoadedModel, placeModel, type ModelRecord } from './loadedModel.ts'
import { nodeRows, placementHides, rowAnchor } from './nodeRows.ts'
import { placedTargets } from './placedTargets.ts'
import { placedRowOf } from './placedRows.ts'

/** A compiled model's graph: a body holding an arm, whose mesh it draws, and a leg mesh at the
 *  top; its partition's cell 3 hangs its node under the arm, cell 4 its node under the root. The
 *  leg is hidden by its file when `legHidden`. */
function compiled(legHidden = false) {
  const root = new Group(),
    body = new Object3D(),
    arm = new Object3D(),
    armMesh = new Mesh(new Geometry(), new Material('meshStandard')),
    leg = new Mesh(new Geometry(), new Material('meshStandard'))
  for (const [node, name] of [
    [root, 'root'],
    [body, 'body'],
    [arm, 'arm'],
    [armMesh, 'armMesh'],
    [leg, 'leg'],
  ] as const)
    node.name = name
  leg.visible = !legHidden
  root.add(body, leg)
  body.add(arm)
  arm.add(armMesh)
  const parents = new Map([
    [3, arm],
    [4, root],
  ])
  const cells = {
    parentOf: (at: RowCell, row: number) => (row === 0 ? parents.get(at.cell) : undefined),
    placement: () => cells,
  }
  const record = {
    scene: { source: root, nodes: [body, arm, armMesh, leg], partitions: [cells] },
  } as unknown as ModelRecord
  return { model: new LoadedModel(record), root, body, arm, armMesh, leg }
}

/** Row `index` of a mesh of the model's own, drawn from `mesh` at every placement. */
const meshRow = (mesh: Object3D, index = 0) =>
  ({ rows: { sources: [mesh, mesh] }, index }) as unknown as PlacementOf
/** Row 0, which cell `cell` placed. */
const cellRow = (cell: number) =>
  ({
    rows: { cells: [{ cell, node: 0, instance: 0, hlod: 0, proxy: false }] },
    index: 0,
  }) as unknown as PlacementOf

/** Whether `keeps` keeps a row: its anchor under the node it names. */
const kept =
  (keeps: RowsUnder) =>
  (at: PlacementOf): boolean => {
    for (let up = keeps.anchor(at); up; up = up.parent ?? undefined)
      if (up === keeps.node) return true
    return false
  }

/** The names of `nodes`, sorted: what a failure prints, never a whole node. */
const names = (nodes: Iterable<Object3D | undefined>) =>
  [...nodes].map((node) => node?.name ?? '-').sort()

test('a node of the file places the rows hung under it: its meshes’ and its cells’', () => {
  const { model, armMesh, leg } = compiled()
  const anchors = [meshRow(armMesh), cellRow(3), cellRow(4), cellRow(5)].map((at) =>
    rowAnchor(model, at),
  )
  // A mesh of its own hangs from itself, a cell row from the core node it hangs under, a row no
  // cell holds from none.
  assert.deepEqual(
    anchors.map((node) => node?.name ?? '-'),
    ['armMesh', 'arm', 'root', '-'],
  )
  const rows = [meshRow(armMesh), meshRow(leg), cellRow(3), cellRow(4)]
  for (const name of ['arm', 'body']) {
    const keeps = kept(nodeRows(model, model.getObjectByName(name)!)!)
    assert.deepEqual(rows.map(keeps), [true, false, true, false], `${name}: its subtree’s rows`)
  }
  const keeps = kept(nodeRows(model, model.getObjectByName('leg')!)!)
  assert.deepEqual(rows.map(keeps), [false, true, false, false])
  assert.ok(nodeRows(model, new Object3D()) === undefined, 'a node a page added names none')
})

test('a row drawing a placement’s own object of a mesh hangs from the file’s mesh', () => {
  const { model, armMesh } = compiled()
  const again = placeModel(model),
    arm = again.getObjectByName('arm')!
  // The placement holds nodes of its own: its rows draw its own objects of the meshes.
  const own = placedRowOf(again, armMesh)
  assert.notEqual(own, armMesh)
  const at = { rows: { sources: [armMesh, own] }, index: 1 } as unknown as PlacementOf
  assert.equal(rowAnchor(again, at), armMesh)
  assert.equal(kept(nodeRows(again, arm)!)(at), true, 'its arm keeps the row')
})

test('a ray names a node inside a placement as that placement’s rows under it, the model whole once named', () => {
  const { model, root, armMesh } = compiled()
  const again = placeModel(model),
    arm = again.getObjectByName('arm')!
  const [, target] = placedTargets([model, again], [arm])
  assert.ok(target && !('isObject3D' in target))
  assert.ok(target.graph === root && target.placement === 1, 'the second placement’s graph')
  assert.deepEqual([meshRow(armMesh, 1), cellRow(4)].map(kept(target.keeps!)), [true, false])
  const whole = placedTargets([model, again], [again, arm])
  assert.equal(whole.length, 3, 'the model named whole, the node not again')
  assert.ok(!('isObject3D' in whole[2]) && whole[2].placement === 1 && !whole[2].keeps)
  const plain = [new Object3D()]
  assert.ok(placedTargets([model, again], plain) === plain, 'a list naming no model is itself')
})

test('a hidden node hides its subtree in its own placement alone, read again only once a node changed', () => {
  const { model, leg } = compiled(true)
  const again = placeModel(model)
  const before = placementHides(model)
  assert.deepEqual(names(before), ['leg'], 'what its file hides')
  assert.ok(placementHides(model) === before, 'the same set while nothing changed')
  model.getObjectByName('arm')!.visible = false
  assert.deepEqual(names(placementHides(model)), ['arm', 'armMesh', 'leg'])
  assert.deepEqual(names(placementHides(again)), ['leg'], 'the other placement draws its arm')
  // A node its file hides, shown by a page in one placement: drawn there alone.
  again.getObjectByName('leg')!.visible = true
  assert.deepEqual(names(placementHides(again)), [])
  assert.ok(placementHides(model).has(leg))
  assert.equal(leg.visible, false, 'the graph keeps its file’s visibility')
  model.getObjectByName('arm')!.visible = true
  assert.deepEqual(names(placementHides(model)), ['leg'], 'shown again')
})

test('a placement’s hidden graph is read at its nodes’ revision, the same objects kept as one set', () => {
  const { model } = compiled(true)
  const arm = model.getObjectByName('arm')!
  arm.visible = false
  const hidden = placementHides(model)
  // Every read of a node's visibility counted: none while no node was shown or hidden.
  let read = 0
  const own = Object.getPrototypeOf(arm) as object
  Object.defineProperty(arm, 'visible', {
    configurable: true,
    get: () => (read++, Reflect.get(own, 'visible', arm)),
  })
  placementHides(model)
  model.getObjectByName('leg')
  assert.ok(placementHides(model) === hidden && read === 0, 'nothing read: no node shown or hidden')
  delete (arm as { visible?: boolean }).visible
  model.getObjectByName('armMesh')!.visible = false
  assert.ok(placementHides(model) === hidden, 'a node under a hidden one hidden: the same set')
})
