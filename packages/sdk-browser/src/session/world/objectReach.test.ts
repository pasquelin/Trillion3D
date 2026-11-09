// What sees an object beyond the views (`visibleInReflections`, `visibleInRayTracing`,
// `affectIndirectLighting`) and how far it is drawn (`maxDrawDistance`): switches of the node, held
// in its table of switches at no cost while they keep their defaults. Those its placement's row
// carries — its casting bits, its draw distance — reach the world once per change, as `castShadow`
// does (`SceneLink.shadow`), and the row writes them for the cut, the shadows and the rays.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import type { SceneLink } from '../../../../sdk-core/src/world/object/sceneLink.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { createPlacementRows, rowDrawDistance } from '../../placement/rows/rows.ts'
import { followPlacementRows } from '../../placement/update.ts'
import { createWorldPoses } from './poses/poses.ts'
import { noModels } from './models/models.fixture.ts'
import { eachRun } from './poses/rowRuns.fixture.ts'
import { sceneWithLoads } from '../saved/savedScene.fixture.ts'
import type { Seat } from './batches.ts'
import type { ClusterRoot } from '../../geometry/selection/types.ts'
import { createWorldModels } from './models/models.ts'
import { loadedModel } from './models/models.fixture.ts'
import { writeModelNode } from './models/modelNodes.ts'
import { placeModel } from './models/loadedModel.ts'
import { createWorldRanks } from './ranks.ts'

const box = () => object.mesh(geometry.box(1, 1, 1))

/** The nodes `node`'s world was told of (`SceneLink.shadow`). */
function told(node: ReturnType<typeof box>) {
  const heard: unknown[] = []
  node._link = { shadow: (n: unknown) => void heard.push(n) } as Partial<SceneLink> as SceneLink
  return heard
}

test('the switches hold their defaults, refuse what they cannot hold, and a copy keeps them', () => {
  const node = box()
  const read = () => [
    node.visibleInReflections,
    node.visibleInRayTracing,
    node.affectIndirectLighting,
    node.maxDrawDistance,
  ]
  assert.deepEqual(read(), [true, true, true, 0])
  assert.throws(() => (node.visibleInRayTracing = 1 as never), RangeError)
  assert.throws(() => (node.maxDrawDistance = -1), RangeError)
  assert.throws(() => (node.maxDrawDistance = Infinity), RangeError)
  assert.deepEqual(read(), [true, true, true, 0], 'a refused write changes nothing')
  node.visibleInReflections = false
  node.visibleInRayTracing = false
  node.affectIndirectLighting = false
  node.maxDrawDistance = 80
  const copy = node.clone()
  assert.deepEqual(
    [copy.visibleInReflections, copy.visibleInRayTracing, copy.affectIndirectLighting],
    [false, false, false],
  )
  assert.equal(copy.maxDrawDistance, 80)
})

for (const [flag, value] of [
  ['visibleInRayTracing', false],
  ['affectIndirectLighting', false],
  ['affectDistanceFieldLighting', false],
  ['maxDrawDistance', 40],
] as const)
  test(`${flag}, which the row carries, reaches the world once per change`, () => {
    const node = box()
    const heard = told(node)
    ;(node as unknown as Record<string, unknown>)[flag] = value
    ;(node as unknown as Record<string, unknown>)[flag] = value
    assert.deepEqual(heard, [node], 'a write that changes nothing tells nothing')
  })

test('what the views alone read of an object is not told to its world: the offsets read it', () => {
  const node = box()
  const heard = told(node)
  node.visibleInReflections = false
  node.ownerNoSee = true
  assert.deepEqual(heard, [])
})

/** One seated mesh at row 1 of a batch of `size` rows, its poses and its seat. */
function seated(mesh: Mesh, size = 2) {
  const rows = createPlacementRows(size)
  return { rows, poses: createWorldPoses(), seat: { batch: { rows }, row: 1 } as unknown as Seat }
}

test('a mesh’s maxDrawDistance reaches its row, and the row hands it to its root', () => {
  const mesh = box()
  const { rows, poses, seat } = seated(mesh)
  poses.writeSeat(mesh, seat, true)
  assert.equal(rows.drawDistance, undefined, 'no distance: no column made')
  mesh.maxDrawDistance = 50
  poses.writeSeat(mesh, seat, true)
  assert.deepEqual(rowDrawDistance({ rows, index: 1 }), { min: 0, max: 50, perInstance: false })
  assert.equal(rowDrawDistance({ rows, index: 0 }), undefined, 'the other row names none')
  const root = { placement: { rows, index: 1 } } as unknown as ClusterRoot<unknown>
  const flipped: unknown[] = []
  followPlacementRows([root], rows, 1, 1, (_, r) => void flipped.push(r.drawDistance))
  assert.deepEqual(flipped, [{ min: 0, max: 50, perInstance: false }], 'the cut is handed it')
  mesh.maxDrawDistance = 0
  poses.writeSeat(mesh, seat, true)
  assert.equal(rowDrawDistance({ rows, index: 1 }), undefined, 'back to every distance')
})

test('an instanced mesh’s instances are each drawn within its distance, a change writing them all', () => {
  const trees = object.instanced(geometry.box(1, 1, 1), undefined, 3)
  trees.count = 3
  const scene = object.group()
  scene.add(trees)
  const { rows, poses, seat } = seated(trees as unknown as Mesh, 4)
  const seats = new Map([[trees as unknown as Mesh, seat]])
  const composer = { key: {}, epoch: 0, link() {} }
  const frame = () => {
    poses.moved(trees)
    poses.apply(
      scene,
      seats,
      noModels(),
      eachRun(() => {}),
      composer,
    )
  }
  frame()
  trees.maxDrawDistance = 30
  frame()
  for (const index of [1, 2, 3])
    assert.deepEqual(rowDrawDistance({ rows, index }), { min: 0, max: 30, perInstance: true })
})

test('a loaded model’s node takes a draw distance into its placement’s row of the mesh alone', () => {
  const models = createWorldModels(createWorldRanks()),
    { loaded, drawn } = loadedModel([{ meshes: 0 }])
  const other = placeModel(loaded)
  const draws = models.drawsOf(loaded)
  models.place(other)
  drawn[0].name = 'mesh'
  const node = loaded.getObjectByName('mesh')!
  node.maxDrawDistance = 60
  writeModelNode(node)
  models.pose(loaded, true)
  models.pose(other, true)
  const { rows } = draws.rowed[0]
  assert.deepEqual(rowDrawDistance({ rows, index: 0 }), { min: 0, max: 60, perInstance: false })
  assert.equal(rowDrawDistance({ rows, index: 1 }), undefined, 'the other placement’s is drawn')
  assert.equal(drawn[0].maxDrawDistance, 0, 'the graph keeps its file’s')
})

test('the four switches are saved with the world, the defaults not written', async () => {
  const scene = sceneWithLoads([])
  const set = box()
  set.visibleInReflections = false
  set.visibleInRayTracing = false
  set.affectIndirectLighting = false
  set.maxDrawDistance = 120
  scene.add(set, box())
  const saved = JSON.parse(JSON.stringify(scene.toJSON()))
  for (const name of ['visibleInReflections', 'maxDrawDistance'])
    assert.equal(name in saved.children[1], false, `${name}: the default is not written`)
  const again = sceneWithLoads([])
  await again.fromJSON(saved)
  const back = again.children[0] as ReturnType<typeof box>
  assert.deepEqual(
    [back.visibleInReflections, back.visibleInRayTracing, back.affectIndirectLighting],
    [false, false, false],
  )
  assert.equal(back.maxDrawDistance, 120)
})
