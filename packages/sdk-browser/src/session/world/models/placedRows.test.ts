// What a placement's rows draw of a compiled model's mesh (`placedRows.ts`): the object's own
// switches reach every row it places — its instances' copies, a plain placement's meshes —, as
// an instanced component's flags are every instance's, and a switch its rows do not carry writes
// none of them again.
import '../../../wasm/sdkWasm.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { Matrix4 } from '../../../../../sdk-core/src/world/math/matrix4.ts'
import {
  MOVABLE_ROOT,
  NO_DISTANCE_FIELD_ROOT,
  NO_INDIRECT_ROOT,
  NO_RAY_TRACING_ROOT,
} from '../../../visibility/shader/castingMark.ts'
import {
  OBJECT_NOT_IN_CAPTURES,
  objectBits,
  switchesOfObject,
} from '../../../geometry/rows/page/offsetRow.ts'
import { createWorldPoses } from '../poses/poses.ts'
import type { PoseComposer } from '../poses/poseState.ts'
import { createWorldRanks } from '../ranks.ts'
import { loadedModel, meshLinks } from './models.fixture.ts'
import { createWorldModels } from './models.ts'
import { ModelInstances } from './modelInstances.ts'
import { placementIndex } from './loadedModel.ts'
import { PlacedRow } from './placedRows.ts'

/** Three copies of a model of two meshes beside a plain placement of it, in a world whose session
 *  composes their rows; the object's writes heard as a world hears them. */
function grassWorld() {
  const { loaded, drawn } = loadedModel(meshLinks(2))
  const grass = new ModelInstances(loaded, 3)
  for (let i = 0; i < 3; i++) grass.setMatrixAt(i, new Matrix4().makeTranslation(i, 0, 0))
  const scene = new Object3D()
  scene.add(loaded, grass)
  const models = createWorldModels(createWorldRanks())
  models.place(loaded)
  models.place(grass)
  const poses = createWorldPoses()
  grass._link = { instances: poses.instances, pose: poses.moved, shadow: poses.moved } as never
  let whole = 0
  const composer: PoseComposer = {
    key: scene,
    epoch: 0,
    link: (parent, _world, links, all) => void (parent === grass && all && links.length && whole++),
  }
  const frame = () => {
    poses.moved(loaded)
    poses.moved(grass)
    poses.apply(scene, new Map(), models, () => {}, composer)
  }
  const { rowed } = models.drawsOf(grass)
  const first = placementIndex(grass)
  /** Each copy row's casting, the plain placement's first, then its objects, in every source. */
  const read = () => ({
    casting: rowed.map((source) => [...source.rows.casting.subarray(0, first + 3)]),
    matrices: rowed.map((source) => [...source.rows.matrices]),
    live: rowed.map((source) => [...source.rows.live.subarray(0, first + 3)]),
  })
  return { loaded, drawn, grass, frame, rowed, first, read, whole: () => whole }
}

test('the instances’ own switches reach every copy, and change nothing else', () => {
  const w = grassWorld()
  w.frame()
  const before = w.read()
  w.grass.visibleInRayTracing = false
  w.grass.affectIndirectLighting = false
  w.grass.affectDistanceFieldLighting = false
  w.grass.mobility = 'movable'
  w.grass.visibleInReflections = false
  w.frame()
  const bits = NO_RAY_TRACING_ROOT | NO_INDIRECT_ROOT | NO_DISTANCE_FIELD_ROOT | MOVABLE_ROOT
  const after = w.read()
  assert.deepEqual(
    after.casting,
    w.rowed.map(() => [0, bits, bits, bits]),
    'every copy of every mesh takes them; the plain placement none',
  )
  assert.deepEqual([after.matrices, after.live], [before.matrices, before.live], 'nothing else')
  const captured = (row: number) =>
    objectBits(switchesOfObject(w.rowed[0].rows.sources?.[row] ?? undefined)) &
    OBJECT_NOT_IN_CAPTURES
  assert.deepEqual(
    [0, 1, 2, 3].map(captured),
    [0, OBJECT_NOT_IN_CAPTURES, OBJECT_NOT_IN_CAPTURES, OBJECT_NOT_IN_CAPTURES],
    'their offset rows read the object: out of the captures, the plain placement in',
  )
  assert.equal(w.rowed[0].rows.sources?.[0], w.drawn[0], 'the plain placement draws the file’s')
  assert.equal(w.drawn[0].visibleInRayTracing, true, 'the file’s mesh keeps its switches')
})

test('a switch of the instances their rows do not carry writes no copy again', () => {
  const w = grassWorld()
  w.grass.visibleInReflections = false
  w.frame()
  const linked = w.whole()
  // The holdout is the offset row's alone: a move sends the object's world, no copy written.
  w.grass.holdout = true
  w.grass.position.x = 1
  w.frame()
  assert.equal(w.whole(), linked, 'no copy linked again')
  assert.equal(switchesOfObject(w.rowed[0].rows.sources?.[w.first] ?? undefined).holdout, true)
  // One they carry writes them all, once.
  w.grass.visibleInRayTracing = false
  w.frame()
  assert.equal(w.whole(), linked + 1, 'every copy linked again')
  assert.equal(w.rowed[0].rows.casting[w.first], NO_RAY_TRACING_ROOT)
})

test('the first node a placement builds makes its rows draw its own objects at the next frame', () => {
  const { loaded, drawn } = loadedModel(meshLinks(1))
  drawn[0].name = 'face'
  const scene = new Object3D(),
    models = createWorldModels(createWorldRanks()),
    poses = createWorldPoses()
  scene._link = { pose: poses.moved, posed() {}, structure() {}, content() {} } as never
  scene.add(loaded)
  models.place(loaded)
  poses.moved(loaded)
  poses.apply(scene, new Map(), models, () => {})
  const { rows } = models.drawsOf(loaded).rowed[0]
  assert.equal(rows.sources?.[0], drawn[0], 'nothing of its own: the file’s mesh')
  // A page looks a node up to write its weights: nothing moves, its rows draw its own object.
  loaded.getObjectByName('face')
  poses.apply(scene, new Map(), models, () => {})
  assert.ok(rows.sources?.[0] instanceof PlacedRow, 'its own object of the mesh')
})

test('a placed model’s first switch reaches its rows’ objects at the next frame, though no row carries it', () => {
  const { loaded, drawn } = loadedModel(meshLinks(1))
  const scene = new Object3D(),
    models = createWorldModels(createWorldRanks()),
    poses = createWorldPoses()
  scene._link = {
    pose: poses.moved,
    posed() {},
    structure() {},
    content() {},
    shadow: poses.moved,
  } as never
  scene.add(loaded)
  models.place(loaded)
  const composer: PoseComposer = { key: scene, epoch: 0, link() {} }
  const frame = () => poses.apply(scene, new Map(), models, () => {}, composer)
  poses.moved(loaded)
  frame()
  const { rows } = models.drawsOf(loaded).rowed[0]
  // What the views alone read: the model tells its world all the same, its first switch.
  loaded.visibleInReflections = false
  frame()
  const captured = objectBits(switchesOfObject(rows.sources?.[0] ?? undefined))
  assert.equal(captured & OBJECT_NOT_IN_CAPTURES, OBJECT_NOT_IN_CAPTURES, 'out of the captures')
  assert.equal(drawn[0].visibleInReflections, true, 'the file’s mesh in')
})
