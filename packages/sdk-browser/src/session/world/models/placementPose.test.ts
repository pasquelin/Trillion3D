// Every placement of a compiled model owns its node state, as Unreal's components own theirs over
// a read-only asset: its pose — its rows and its joint matrices —, its flags and switches; the
// graph its placements share is the file's, never written.
import '../../../wasm/sdkWasm.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { HALF_PI } from '../../../../../math/src/constants.ts'
import { MATRIX_VALUES } from '../../../../../math/src/batch/strides.ts'
import { Group, Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import { PALETTE_FLOATS, Skeleton } from '../../../../../sdk-core/src/world/animation/skeleton.ts'
import { placementDeformation } from '../../../deformation/placementSource.ts'
import { createSkinPalettes } from '../../../deformation/skinPalettes.ts'
import type { Deformed } from '../../../deformation/frame.ts'
import { rowDrawDistance } from '../../../placement/rows/rows.ts'
import { NO_RAY_TRACING_ROOT } from '../../../visibility/shader/castingMark.ts'
import {
  OBJECT_NOT_IN_CAPTURES,
  objectBits,
  switchesOfObject,
} from '../../../geometry/rows/page/offsetRow.ts'
import { createWorldPoses } from '../poses/poses.ts'
import { createWorldRanks } from '../ranks.ts'
import { LoadedModel, placeModel, placementIndex, type ModelRecord } from './loadedModel.ts'
import { createWorldModels } from './models.ts'
import { ModelMeshSource } from './modelMeshSource.ts'

const JOINTS = 3

/** A character's graph as its loader builds it: hips, a spine, a hand at the end of it; a body
 *  mesh skinned by the three, and a prop the hand holds. Each mesh drawn by rows of its own. */
function character() {
  const root = new Group(),
    hips = new Object3D(),
    spine = new Object3D(),
    hand = new Object3D(),
    body = new Object3D()
  for (const [node, name] of [
    [root, 'Scene'],
    [hips, 'hips'],
    [spine, 'spine'],
    [hand, 'hand'],
    [body, 'body'],
  ] as const)
    node.name = name
  hips.position.set(0, 1, 0)
  spine.position.set(0, 0.5, 0)
  hand.position.set(0.3, 0, 0)
  root.add(hips, body)
  hips.add(spine)
  spine.add(hand)
  const skin = new Mesh(new Geometry(), new Material('meshStandard')),
    prop = new Mesh(new Geometry(), new Material('meshStandard'))
  skin.name = 'skin'
  prop.name = 'prop'
  body.add(skin)
  hand.add(prop)
  root.updateMatrixWorld(true)
  skin.skeleton = new Skeleton([hips, spine, hand])
  const links = [{ meshes: 0 }, { meshes: 1 }]
  const record = {
    base: 'file:///cache/',
    manifestUrl: 'file:///cache/manifest.json',
    metadataUrl: 'file:///cache/clusters.json',
    metadata: {
      primitives: links.map(({ meshes }) => ({ mesh: meshes, primitive: 0, pages: [] })),
    },
    scene: {
      source: root,
      nodes: [hips, spine, hand, body],
      associations: new Map([
        [skin, links[0]],
        [prop, links[1]],
      ]),
      partitions: [],
      textureCaches: [],
    },
  } as unknown as ModelRecord
  return { record, root, hips, spine, hand, skin, prop }
}

/** Two placements of one character, A and B, in a world that writes their rows on the CPU. */
function world() {
  const made = character()
  const a = new LoadedModel(made.record),
    b = placeModel(a)
  a.position.set(-2, 0, 0)
  b.position.set(2, 0, 0)
  const scene = new Object3D()
  scene.add(a, b)
  const models = createWorldModels(createWorldRanks())
  models.place(a)
  models.place(b)
  const poses = createWorldPoses()
  const draws = models.drawsOf(a)
  const source = (mesh: number) => draws.rowed.find((at) => at.mesh === mesh) as ModelMeshSource
  const frame = (...moved: Object3D[]) => {
    for (const node of [a, b, ...moved]) poses.moved(node)
    poses.apply(scene, new Map(), models, () => {})
  }
  return { ...made, a, b, scene, frame, skin: source(0), prop: source(1), models }
}

/** A reference graph posed as a placement is — the graph itself written, as no placement may —
 *  under `at`: the prop's world and the skin's palette there, as a lone graph draws them. */
function reference(at: readonly number[], pose: (graph: ReturnType<typeof character>) => void) {
  const graph = character(),
    holder = new Object3D()
  holder.position.set(at[0], at[1], at[2])
  holder.add(graph.root)
  pose(graph)
  holder.updateMatrixWorld(true)
  const palette = new Float32Array(JOINTS * PALETTE_FLOATS)
  graph.skin.skeleton!.palette(graph.skin.matrixWorld.elements, palette)
  return { prop: [...graph.prop.matrixWorld.elements], palette: [...palette] }
}

const near = (a: ArrayLike<number>, b: ArrayLike<number>, eps = 1e-6) =>
  a.length === b.length && Array.from(a).every((value, i) => Math.abs(value - b[i]) < eps)

/** Row `row` of a source's matrices. */
const rowOf = (source: ModelMeshSource, row: number) =>
  source.rows.matrices.slice(row * MATRIX_VALUES, (row + 1) * MATRIX_VALUES)

test('two placements of one model pose their own bones, in their rows and joint matrices', () => {
  const w = world()
  const rest = [w.hips, w.spine, w.hand].map((node) => [
    ...node.position.toArray(),
    ...node.quaternion.toArray(),
  ])
  const restWorld = [...w.hand.matrixWorld.elements]
  w.frame()
  // A clip turns A's spine; a page moves B's hand.
  const spine = w.a.bone('spine')!,
    hand = w.b.bone('hand')!
  spine.rotation.set(0, 0, HALF_PI)
  hand.position.set(0.3, 0.2, 0)
  w.frame(spine, hand)
  const [ra, rb] = [w.a, w.b].map(placementIndex)
  const refA = reference([-2, 0, 0], (g) => g.spine.rotation.set(0, 0, HALF_PI))
  const refB = reference([2, 0, 0], (g) => g.hand.position.set(0.3, 0.2, 0))
  assert.ok(near(rowOf(w.prop, ra), refA.prop), 'A’s prop follows A’s turned spine')
  assert.ok(near(rowOf(w.prop, rb), refB.prop), 'B’s prop follows B’s moved hand')
  // Each row's joint matrices, as the deformation writes them from the object its row draws.
  const capacities = new Map()
  const entry = (row: number): Deformed => ({
    world: { elements: rowOf(w.skin, row) },
    mesh: placementDeformation({ placement: { rows: w.skin.rows, index: row } }, {}, capacities)
      .mesh,
    shape: { joints: JOINTS, targets: 0, waves: 0, soft: 0 },
    reach: { joints: [], targets: [] },
  })
  const entries = [entry(ra), entry(rb)],
    floats = JOINTS * PALETTE_FLOATS,
    block = new Float32Array(floats * 4)
  const palettes = createSkinPalettes(entries, block)
  entries.forEach((at, i) => palettes.write(i, at, i * 2 * floats, floats, true, false))
  const paletteOf = (i: number) => block.slice(i * 2 * floats, i * 2 * floats + floats)
  assert.ok(near(paletteOf(0), refA.palette), 'A’s joints bend by A’s pose')
  assert.ok(near(paletteOf(1), refB.palette), 'B’s joints bend by B’s pose')
  assert.ok(!near(paletteOf(0), paletteOf(1)), 'two poses, two palettes')
  // A turns again: its joints follow, B's are read unchanged.
  spine.rotation.set(0, 0, -HALF_PI)
  w.frame(spine)
  const moved = entries.map((at, i) => palettes.write(i, at, i * 2 * floats, floats, false, false))
  assert.deepEqual(moved, [true, false], 'A’s palette written again, B’s held')
  assert.ok(near(paletteOf(1), refB.palette), 'B’s joints left as they were')
  // B lifts its hips, above the hand it moved: both poses hold, the hand's under the hips'.
  const hips = w.b.bone('hips')!
  hips.position.y = 2
  w.frame(hips)
  const lifted = reference([2, 0, 0], (g) => {
    g.hips.position.y = 2
    g.hand.position.set(0.3, 0.2, 0)
  })
  assert.ok(near(rowOf(w.prop, rb), lifted.prop), 'B’s prop follows its hips and its hand')
  // The file's graph is never written: its rest is every placement's.
  const now = [w.hips, w.spine, w.hand].map((node) => [
    ...node.position.toArray(),
    ...node.quaternion.toArray(),
  ])
  assert.deepEqual(now, rest, 'the graph holds its file’s pose')
  assert.deepEqual([...w.hand.matrixWorld.elements], restWorld, 'and its file’s worlds')
  assert.deepEqual(w.a.skeleton.bones[1].quaternion, [0, 0, 0, 1], 'the rest is the file’s')
  const fresh = placeModel(w.a)
  assert.equal(fresh.bone('spine')!.quaternion.z, 0, 'a new placement stands at the file’s rest')
})

test('a switch on an inner node of one placement leaves another placement as it stands', () => {
  const w = world()
  w.frame()
  const prop = w.a.getObjectByName('prop')!
  prop.maxDrawDistance = 5
  prop.visibleInRayTracing = false
  prop.visibleInReflections = false
  w.frame(prop)
  const [ra, rb] = [w.a, w.b].map(placementIndex)
  const { rows } = w.prop
  const readRows = () => ({
    distance: [ra, rb].map((index) => rowDrawDistance({ rows, index })?.max),
    casting: [rows.casting[ra], rows.casting[rb]],
    captured: [ra, rb].map(
      (index) =>
        objectBits(switchesOfObject(rows.sources?.[index] ?? undefined)) & OBJECT_NOT_IN_CAPTURES,
    ),
  })
  const expected = {
    distance: [5, undefined],
    casting: [NO_RAY_TRACING_ROOT, 0],
    captured: [OBJECT_NOT_IN_CAPTURES, 0],
  }
  assert.deepEqual(readRows(), expected, 'A’s prop alone culled, untraced, out of the captures')
  // B posed next writes its own rows: A's switch never reaches them.
  const hand = w.b.bone('hand')!
  hand.position.y = 0.1
  w.frame(hand)
  assert.deepEqual(readRows(), expected, 'B posed again, its prop still drawn')
  assert.equal(w.record.scene.source.getObjectByName('prop')!.maxDrawDistance, 0, 'the file’s')
})
