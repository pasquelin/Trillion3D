// Copies of a compiled model as one object (`object.instances(model, { capacity })`): one more
// placement of its record holding a run of ranks, each copy a row of every mesh of the model — the
// object's world times the copy's matrix times the mesh's world in the graph —, drawn while among
// the count, casting and drawn within a distance as the object says; copies written send their rows
// alone, the object destroyed parks its run and gives it back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { Matrix4 } from '../../../../../sdk-core/src/world/math/matrix4.ts'
import type { SceneLink } from '../../../../../sdk-core/src/world/object/sceneLink.ts'
import { rowDrawDistance, type PlacementRows } from '../../../placement/rows/rows.ts'
import { SHADOWLESS_ROOT } from '../../../visibility/shader/castingMark.ts'
import { createWorldModels } from './models.ts'
import { createWorldRanks } from '../ranks.ts'
import { createWorldPoses } from '../poses/poses.ts'
import { eachRun } from '../poses/rowRuns.fixture.ts'
import type { PoseComposer } from '../poses/poseState.ts'
import type { PageSurface } from '../../../geometry/pages/surface.ts'
import { loadedModel, meshLinks } from './models.fixture.ts'
import { placeModel, placementIndex, placementRows } from './loadedModel.ts'
import { answerModelInstances, isModelInstances, ModelInstances } from './modelInstances.ts'
import { joinWorld } from './modelJoin.fixture.ts'

const refused = { code: 'INVALID_INSTANCES' }
// As a world's loader says it (`../loader.ts`).
answerModelInstances()

test('copies of a model are one more placement of its record, holding a run of ranks', () => {
  const { loaded } = loadedModel(meshLinks(2))
  const grass = object.instances(loaded, { capacity: 3 })
  assert.ok(isModelInstances(grass))
  assert.ok(grass.record === loaded.record, 'its manifest, graph, pages and images, read once')
  assert.deepEqual([placementIndex(grass), placementRows(grass)], [1, 3])
  assert.equal(placementIndex(placeModel(loaded)), 4, 'a placement after it ranked past its run')
  assert.deepEqual([grass.count, grass.castShadow, grass.collision], [3, true, false])
  assert.equal(grass.lights.length, 0, 'no light of the file per copy')
  assert.throws(() => (grass.collision = true), refused)
  assert.throws(() => object.instances(loaded, { capacity: -1 }), refused)
  const partitioned = loadedModel(meshLinks(1), { partitions: [{}] }).loaded
  assert.throws(() => object.instances(partitioned, { capacity: 2 }), refused)
})

/** Three copies of a model of two meshes — the second 2 up in its graph —, a step apart along x,
 *  the object at y 10 and scaled 2, in a scene; its record's draws, the copies placed. */
function copies() {
  const { loaded, drawn } = loadedModel(meshLinks(2))
  drawn[1]!.position.set(0, 2, 0)
  const grass = new ModelInstances(loaded, 3)
  for (let at = 0; at < 3; at++) grass.setMatrixAt(at, new Matrix4().makeTranslation(at, 0, 0))
  grass.position.set(0, 10, 0)
  grass.scale.setScalar(2)
  const scene = new Object3D()
  scene.add(grass)
  scene.updateMatrixWorld(true)
  const models = createWorldModels(createWorldRanks())
  const { rowed } = models.drawsOf(grass)
  return { loaded, drawn, grass, scene, models, rowed }
}

/** Where row `row` of `rows` stands on x and y, and whether it is drawn. */
const rowAt = (rows: PlacementRows, row: number) => [
  rows.matrices[16 * row + 12],
  rows.matrices[16 * row + 13],
  rows.live[row],
]

test('each copy is a row of every mesh: the object’s world, times its matrix, times the mesh’s', () => {
  const { grass, drawn, models, rowed } = copies()
  models.pose(grass, true)
  grass.count = 2
  models.pose(grass, true)
  assert.ok(
    rowed.every(({ rows }) => rows.capacity >= 4),
    'a row per copy past the first model’s',
  )
  assert.deepEqual(
    [1, 2, 3].map((row) => rowAt(rowed[0]!.rows, row)),
    [
      [0, 10, 1],
      [2, 10, 1],
      [4, 10, 0],
    ],
    'each step twice as long, the copy past the count parked',
  )
  assert.deepEqual(rowAt(rowed[1]!.rows, 2), [2, 14, 1], 'the mesh 2 up in its graph: 4 up here')
  assert.equal(rowed[0]!.rows.live[0], 0, 'the first model’s row, never placed, parked')
  // A node of the copies' own hidden, as a placement hides one (`placementHides`).
  drawn[1]!.name = 'Leaf'
  grass.getObjectByName('Leaf')!.visible = false
  models.pose(grass, true)
  assert.deepEqual(
    [rowed[0]!.rows.live[2], rowed[1]!.rows.live[2]],
    [1, 0],
    'a mesh the copies hide, parked in every copy',
  )
  models.pose(grass, false)
  const live = rowed.flatMap(({ rows }) => [...rows.live.subarray(1, 4)])
  assert.deepEqual(live, [0, 0, 0, 0, 0, 0], 'the object hidden: no copy drawn')
})

test('one shadow and one distance for every copy, the object’s, the distance tested per copy', () => {
  const { grass, models, rowed } = copies()
  models.pose(grass, true)
  const { rows } = rowed[1]!
  assert.equal(rows.casting[2]! & SHADOWLESS_ROOT, 0, 'casting as the mesh says')
  assert.equal(rowDrawDistance({ rows, index: 2 }), undefined, 'drawn at every distance')
  grass.castShadow = false
  grass.maxDrawDistance = 40
  models.pose(grass, true)
  assert.ok([1, 2, 3].every((row) => rows.casting[row]! & SHADOWLESS_ROOT))
  assert.deepEqual(rowDrawDistance({ rows, index: 3 }), { min: 0, max: 40, perInstance: true })
  assert.equal(rows.casting[0]! & SHADOWLESS_ROOT, 0, 'another placement’s row untouched')
})

/** `copies()` linked to a world's poses as a world links them: each frame's runs of rows sent, by
 *  the rank of their source; `composer`, if given, the session's composition. */
function framed(composer?: PoseComposer) {
  const world = copies(),
    { grass, scene, models, rowed } = world
  const poses = createWorldPoses()
  const instances = (node: Object3D, from: number, to: number) => poses.instances(node, from, to)
  const pose = (node: Object3D) => poses.moved(node)
  grass._link = { instances, pose, shadow: pose } as Partial<SceneLink> as SceneLink
  models.pose(grass, true)
  const sent: number[][] = []
  const send = eachRun((rows, from, to) => {
    sent.push([rowed.findIndex((source) => source.rows === rows), from, to])
  })
  const frame = () => poses.apply(scene, new Map(), models, send, composer)
  return { ...world, poses, sent, frame }
}

test('copies written send their rows alone before the next frame; a new count their flags', () => {
  const { grass, models, rowed, sent, frame } = framed()
  const write = models.copies
  let writers = 0
  models.copies = (...asked) => (writers++, write(...asked))
  grass.setMatrices(new Matrix4().makeTranslation(9, 0, 0).elements, 2)
  grass.setMatrixAt(0, new Matrix4())
  frame()
  assert.deepEqual(sent, [
    [0, 1, 1],
    [0, 3, 3],
    [1, 1, 1],
    [1, 3, 3],
  ])
  assert.equal(writers, 1, 'two runs, one writer: the graph, its hidden nodes and dress read once')
  assert.deepEqual(rowAt(rowed[0]!.rows, 3), [18, 10, 1], 'copy 2, at rank 3, moved')
  assert.equal(grass.getMatrixAt(2, new Matrix4()).elements[12], 9, 'read back as written')
  sent.length = 0
  grass.count = 1
  frame()
  assert.deepEqual(sent, [
    [0, 2, 3],
    [1, 2, 3],
  ])
  assert.deepEqual([...rowed[0]!.rows.live.subarray(1, 4)], [1, 0, 0])
  // A hand write names its run (`addUpdateRange`): copy 0, at rank 1.
  sent.length = 0
  grass.instanceMatrix.array[12] = 3
  grass.instanceMatrix.addUpdateRange(0, 16)
  grass.instanceMatrix.needsUpdate = true
  frame()
  assert.deepEqual(sent, [
    [0, 1, 1],
    [1, 1, 1],
  ])
  assert.deepEqual(rowAt(rowed[0]!.rows, 1), [6, 10, 1])
})

test('a move of the copies sends their world alone once linked, each copy at its matrix times each mesh’s', () => {
  const linked: [unknown, number, number[][], boolean][] = []
  const composer: PoseComposer = {
    key: {},
    epoch: 0,
    link: (parent, world, links, whole) =>
      void linked.push([
        parent,
        world[13]!,
        links.map((l) => [l.index, l.local[12]!, l.local[13]!]),
        whole,
      ]),
  }
  const { grass, models, rowed, sent, frame } = framed(composer)
  const write = models.copies
  let writers = 0
  models.copies = (...asked) => (writers++, write(...asked))
  grass.position.set(0, 20, 0)
  grass.setMatrixAt(1, new Matrix4().makeTranslation(4, 0, 0))
  frame()
  assert.equal(linked.length, 1)
  const [parent, world, links, whole] = linked[0]!
  assert.ok(parent === grass && whole, 'the object’s every link at once')
  assert.equal(world, 20, 'under its world')
  // Copy `i` at rank `1 + i`, a link a mesh: its matrix times the mesh’s, the second 2 up.
  assert.deepEqual(links, [
    [1, 0, 0],
    [1, 0, 2],
    [2, 4, 0],
    [2, 4, 2],
    [3, 2, 0],
    [3, 2, 2],
  ])
  assert.deepEqual(sent, [
    [0, 1, 3],
    [1, 1, 3],
  ])
  assert.equal(writers, 1, 'the copy written with the whole, never again alone')
  assert.deepEqual(
    rowAt(rowed[0]!.rows, 2),
    [2, 10, 1],
    'their matrices the session’s: none written',
  )
  linked.length = sent.length = 0
  grass.position.set(0, 30, 0)
  frame()
  assert.deepEqual(linked, [[grass, 30, [], false]], 'a move: one world, no row')
  assert.deepEqual(sent, [])
  linked.length = 0
  grass.setMatrixAt(2, new Matrix4().makeTranslation(9, 0, 0))
  frame()
  assert.deepEqual(
    linked,
    [
      [
        grass,
        30,
        [
          [3, 9, 0],
          [3, 9, 2],
        ],
        false,
      ],
    ],
    'a copy written: its links alone',
  )
  assert.deepEqual(sent, [
    [0, 3, 3],
    [1, 3, 3],
  ])
  linked.length = 0
  grass.castShadow = false
  frame()
  assert.equal(linked[0]?.[3], true, 'a shadow flipped: written and linked whole again')
})

test('a material the copies wear in a slot dresses every copy alike', () => {
  const { grass, models, rowed } = copies()
  const [base] = models.bases(grass)
  const surface = base!.declaration as PageSurface
  const { source: variant } = models.variant(grass, base!, {}, surface)
  models.dress(grass, new Map([[base!, variant]]))
  models.pose(grass, true)
  assert.deepEqual([...base!.rows.live.subarray(1, 4)], [0, 0, 0], 'its own source parked')
  assert.deepEqual([...variant.rows.live.subarray(1, 4)], [1, 1, 1], 'the variant drawn')
  assert.deepEqual([...rowed[1]!.rows.live.subarray(1, 4)], [1, 1, 1], 'a mesh it leaves, drawn')
})

test('copies destroyed park their every row and give their run back to the next placement', () => {
  const { loaded, grass, models, rowed } = copies()
  models.pose(grass, true)
  createWorldPoses().forgetModel(models, grass)
  const live = rowed.flatMap(({ rows }) => [...rows.live.subarray(1, 4)])
  assert.deepEqual(live, [0, 0, 0, 0, 0, 0])
  grass.destroy()
  assert.deepEqual(
    [1, 2, 3, 4].map(() => placementIndex(placeModel(loaded))),
    [1, 2, 3, 4],
    'its run taken again before any new rank',
  )
})

test('copies joining a running session grow each source once for their run, nothing else', async () => {
  const { joins, session, calls, members, add, models } = joinWorld()
  joins.opened([])
  const first = loadedModel(meshLinks(2)).loaded
  add(first)
  joins.reconcile(members, session)
  await joins.flying
  calls.length = 0
  const grass = new ModelInstances(first, 100)
  grass.setMatrixAt(99, new Matrix4().makeTranslation(5, 0, 0))
  add(grass)
  joins.reconcile(members, session)
  await joins.flying
  // No source, primitive, page nor image handed again: each source grows its rows, in place.
  assert.deepEqual(calls, ['grow 1→101', 'grow 1→101'])
  const { rows } = models.drawsOf(first).rowed[0]!
  assert.deepEqual(rowAt(rows, 100), [5, 0, 1], 'its last copy written, drawn')
})
