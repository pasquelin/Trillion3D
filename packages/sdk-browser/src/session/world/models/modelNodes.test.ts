import '../../../wasm/sdkWasm.fixture.ts'
import { HALF_PI } from '../../../../../math/src/constants.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { LoadedModel, type ModelRecord } from './loadedModel.ts'
import { placedMatrix } from './placementPose.ts'
import { createWorldPoses } from '../poses/poses.ts'
import { Scene } from '../scene.ts'
import { noModels } from './models.fixture.ts'
import { graphSubtree, localPose, POSE_VALUES } from './modelNodes.ts'
import { box } from '../../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'

/** A compiled model's graph as its loader builds it: a root, a turbine and its rotor, and a
 *  crane nobody looks up. */
function compiledModel() {
  const root = new Object3D(),
    turbine = new Object3D(),
    rotor = new Object3D(),
    crane = new Object3D()
  root.name = 'Scene'
  turbine.name = 'turbine'
  turbine.position.set(10, 0, 0)
  rotor.name = 'rotor'
  rotor.position.set(0, 5, 0)
  crane.name = 'crane'
  root.add(turbine, crane)
  turbine.add(rotor)
  const record = {
    scene: { source: root, nodes: [turbine, rotor, crane] },
  } as unknown as ModelRecord
  return { model: new LoadedModel(record), turbine, rotor }
}

/** Every scene node under `node`, itself left out. */
function countBelow(node: Object3D) {
  let count = -1
  node.traverse(() => count++)
  return count
}

test('a compiled model builds no scene node until one is looked up, then only its chain', () => {
  const { model } = compiledModel()
  assert.equal(countBelow(model), 0, 'loading allocates nothing per graph node')
  const scene = new Object3D()
  scene.add(model)
  const rotor = scene.getObjectByName('rotor')!
  assert.equal(countBelow(model), 3, 'the root, the turbine and the rotor; the crane is left')
  assert.equal(scene.getObjectByName('rotor'), rotor, 'a second lookup finds the same node')
  assert.equal(countBelow(model), 3)
  assert.equal(model.getObjectByName('missing'), undefined)
})

test('every named node of a compiled model is found by name, posed as its graph node', () => {
  const { model, turbine, rotor } = compiledModel()
  for (const graph of [turbine, rotor]) {
    const node = model.getObjectByName(graph.name)!
    assert.ok(node, `${graph.name} is reachable`)
    assert.deepEqual(node.position.toArray(), [graph.position.x, graph.position.y, 0])
  }
  assert.equal(model.getObjectByName('rotor')!.parent, model.getObjectByName('turbine'))
})

test('moving a node of a compiled model poses its placement, the graph left at its file’s', () => {
  const { model, turbine, rotor } = compiledModel()
  const scene = new Object3D()
  scene.add(model)
  const poses = createWorldPoses()
  const node = model.getObjectByName('rotor')!
  node.rotation.set(0, 0, HALF_PI)
  node.visible = false
  poses.moved(node)
  poses.apply(scene, new Map(), noModels(), () => {})
  const placed = placedMatrix(model, rotor)!
  assert.deepEqual([placed[12], placed[13]], [10, 5], 'under the turbine, at its own place')
  assert.ok(Math.abs(placed[0]) < 1e-12 && Math.abs(placed[1] - 1) < 1e-12, 'turned a quarter')
  assert.deepEqual([rotor.position.y, rotor.quaternion.z], [5, 0], 'the graph is the file’s')
  // Its visibility is this placement's own (`placementHides`): the graph its placements share
  // keeps its file's, so another placement still draws its rotor.
  assert.equal(rotor.visible, true, 'the visibility stays the placement’s')
  assert.equal(placedMatrix(model, turbine), undefined, 'its parent stands at its file’s')
})

test('a node whose matrix is its pose is read from its matrix, its move the placement’s', () => {
  const { model, rotor } = compiledModel()
  rotor.position.set(0, 0, 0)
  rotor.matrix.makeTranslation(0, 7, 0)
  rotor.matrixAutoUpdate = false
  const node = model.getObjectByName('rotor')!
  assert.equal(node.position.y, 7, 'the pose comes from the matrix')
  const poses = createWorldPoses()
  poses.moved(node)
  poses.apply(model, new Map(), noModels(), () => {})
  assert.equal(placedMatrix(model, rotor), undefined, 'at its file’s pose: nothing of its own')
  node.position.x = 2
  poses.moved(node)
  poses.apply(model, new Map(), noModels(), () => {})
  assert.deepEqual([...placedMatrix(model, rotor)!.subarray(12, 14)], [12, 7], 'its own pose')
  assert.deepEqual([rotor.matrix.elements[12], rotor.matrix.elements[13]], [0, 7], 'the file’s')
})

test('a pose is read into its place, from its fields or its matrix', () => {
  const { turbine, rotor } = compiledModel()
  turbine.quaternion.set(0, 0, Math.SQRT1_2, Math.SQRT1_2)
  turbine.scale.set(2, 3, 4)
  rotor.matrix.makeTranslation(0, 7, 0)
  rotor.matrixAutoUpdate = false
  const out = new Float64Array(2 + POSE_VALUES)
  assert.equal(localPose(turbine, out, 2), out)
  assert.deepEqual([...out], [0, 0, 10, 0, 0, 0, 0, Math.SQRT1_2, Math.SQRT1_2, 2, 3, 4])
  localPose(rotor, out, 2)
  assert.deepEqual([...out], [0, 0, 0, 7, 0, 0, 0, 0, 1, 1, 1, 1])
})

test('the graph the file carried is left out of a saved scene, its subtree with it', () => {
  const { model } = compiledModel()
  model.getObjectByName('rotor')
  assert.equal(model._fromFile(model.getObjectByName('Scene')!), true)
})

test('a loaded model and a scene root refuse to be cloned, by name', () => {
  const refused = { name: 'EngineError UNSUPPORTED_SCENE_UPDATE', code: 'UNSUPPORTED_SCENE_UPDATE' }
  assert.throws(() => compiledModel().model.clone(), refused)
  assert.throws(() => new Scene(() => Promise.reject(new Error('no load'))).clone(), refused)
})

test('a source node is reached by its index, with the indices below it; none while unnumbered', () => {
  const { model } = compiledModel()
  const found = model._nodeAt(0)!
  assert.equal(found.node, model.getObjectByName('turbine'), 'the node a name finds')
  assert.deepEqual([found.indices, found.radius], [[0, 1], 0], 'its rotor below; nothing drawn')
  assert.equal(model._nodeAt(7), null)
  // Was: a partitioned cache gave no nodes at all. Its nodes now come by source rank, a hole
  // where a cell places one in the core's stead: the others are still found, the hole is not.
  const scene = model.record.scene as { nodes: Object3D[] | null }
  const holed = [...scene.nodes!]
  delete holed[2]
  scene.nodes = holed
  assert.equal(model._nodeAt(2), null, 'a node a cell places has no node of its own')
  assert.deepEqual(model._nodeAt(0)!.indices, [0, 1], 'beside a hole, the subtree still read')
  scene.nodes = null
  assert.equal(model._nodeAt(0), null, 'a replicated scene numbers its nodes otherwise')
})

test('a source node’s subtree reads the box it draws in its own frame, off its origin', () => {
  // A mast 20 m tall, 40 cm wide, its origin at its foot, placed and turned in its graph.
  const root = new Object3D(),
    mast = new Object3D(),
    trunk = new Mesh(box(0.4, 20, 0.4), new Material('meshStandard'))
  mast.position.set(10, 0, -3)
  mast.rotation.set(0, HALF_PI, 0)
  trunk.position.set(0, 10, 0)
  root.add(mast)
  mast.add(trunk)
  const found = graphSubtree([mast, trunk], 0)
  const want = [-0.2, 0, -0.2, 0.2, 20, 0.2]
  assert.ok(
    want.every((v, i) => Math.abs(found.box[i] - v) < 1e-9),
    `${Array.from(found.box)}: along its own axes, over its foot`,
  )
  assert.ok(Math.abs(found.radius - Math.hypot(0.2, 10, 0.2)) < 1e-9, 'its radius about its middle')
  const empty = graphSubtree([new Object3D()], 0)
  assert.ok(empty.box[3] < empty.box[0], 'nothing drawn: an empty box')
})

test('a source node turned 45° reads the box it draws in its own frame, not its world box’s box', () => {
  // A crate 2 m wide turned a quarter of a right angle about the vertical, its child a lid on top.
  // Was: the world box brought back by the turn undone, 1.4 times too wide on each flat axis: the
  // grass was pushed over a footprint twice the crate's.
  const root = new Object3D(),
    crate = new Mesh(box(2, 2, 2), new Material('meshStandard')),
    lid = new Mesh(box(2, 0.2, 2), new Material('meshStandard'))
  crate.position.set(4, 0, -7)
  crate.rotation.set(0, HALF_PI / 2, 0)
  lid.position.set(0, 1.1, 0)
  root.add(crate)
  crate.add(lid)
  const found = graphSubtree([crate, lid], 0)
  const want = [-1, -1, -1, 1, 1.2, 1]
  assert.ok(
    want.every((v, i) => Math.abs(found.box[i] - v) < 1e-9),
    `${Array.from(found.box)}: the crate and its lid along their own axes`,
  )
})

test('the cells of a model hold a node while no cell draws it, or one has placed it', () => {
  const { model, turbine, rotor } = compiledModel()
  const scene = model.record.scene as unknown as {
    nodes: Object3D[]
    streams: Set<number>
    partitions: object[]
  }
  const alone = compiledModel().model
  ;(alone.record.scene as unknown as { partitions: object[] }).partitions = []
  assert.equal(alone._collides(), null, 'no cell draws a model with no partition')
  // The partition draws source node 1 from the rotor the core keeps for its row (`streams`), and
  // node 2, the crane, in the core's stead: no core node.
  let moves = 0
  const placed = new Set<number>()
  const draws = {
    drawn: (node: number) => placed.has(node),
    get changes() {
      return moves
    },
  }
  scene.partitions = [{ draws }]
  scene.streams = new Set([1])
  delete scene.nodes[2]
  assert.equal(model._graphNodeAt(0), turbine)
  assert.equal(model._graphNodeAt(1), rotor)
  assert.equal(model._graphNodeAt(2), null, 'a node a cell places has no graph node')
  const cells = model._collides()!
  assert.equal(model._collides(), cells, 'one reading')
  const held = () => [0, 1, 2, 9].map(cells.holds)
  assert.deepEqual(held(), [true, false, false, false], 'node 0, the core’s, is held')
  placed.add(1)
  placed.add(9)
  moves++
  assert.deepEqual([held(), cells.changes], [[true, true, false, true], 1])
})
