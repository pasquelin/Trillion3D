import '../../../wasm/sdkWasm.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { nearAll } from '../../../../../../tests/kit/assert/near.ts'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import { Skeleton } from '../../../../../sdk-core/src/world/animation/engine.ts'
import { Vector3 } from '../../../../../sdk-core/src/world/math/vector3.ts'
import { LoadedModel, placeModel, type ModelRecord } from './loadedModel.ts'
import { modelRecord } from './modelLoad.ts'
import type { ExplorerScene } from '../../prepare.ts'
import { createWorldPoses } from '../poses/poses.ts'
import { noModels } from './models.fixture.ts'
import { helper } from '../../../api/helperFamily.ts'
import { isHelper, poseSourceOf } from '../helperMark.ts'

/** A character's graph as its loader builds it: a hips node at the top, a spine, a hand at the
 *  end of an arm whose pose is its matrix, and a body mesh that bends by hips, spine and hand. The
 *  graph's root, the scene, is no node of the file. */
function character() {
  const root = new Object3D(),
    hips = new Object3D(),
    spine = new Object3D(),
    arm = new Object3D(),
    hand = new Object3D(),
    body = new Object3D()
  for (const [node, name] of [
    [root, 'Scene'],
    [hips, 'hips'],
    [spine, 'spine'],
    [arm, 'arm'],
    [hand, 'hand'],
    [body, 'body'],
  ] as const)
    node.name = name
  hips.position.set(0, 1, 0)
  spine.position.set(0, 0.5, 0)
  spine.quaternion.set(0, 0, Math.SQRT1_2, Math.SQRT1_2)
  arm.matrix.makeTranslation(0.3, 0, 0)
  arm.matrixAutoUpdate = false
  hand.position.set(0.25, 0, 0)
  hand.scale.set(2, 2, 2)
  root.add(hips, body)
  hips.add(spine)
  spine.add(arm)
  arm.add(hand)
  // The mesh the body node draws, a part of it: no node of the file of its own.
  const skin = new Mesh(new Geometry(), new Material('meshStandard'))
  const inverses = [hips, spine, hand].flatMap((_, j) => [
    1,
    0,
    0,
    0,
    0,
    1,
    0,
    0,
    0,
    0,
    1,
    0,
    j,
    0,
    0,
    1,
  ])
  skin.skeleton = new Skeleton([hips, spine, hand], inverses)
  body.add(skin)
  const record = {
    scene: { source: root, nodes: [hips, spine, arm, hand, body], partitions: [] },
  } as unknown as ModelRecord
  return { model: new LoadedModel(record), hips, spine, arm, hand, skin }
}

/** Writes `node`'s moves into the graph its model is drawn from, as a world's frame does. */
function poseFrame(model: LoadedModel, ...nodes: Object3D[]) {
  const scene = new Object3D()
  scene.add(model)
  const poses = createWorldPoses()
  for (const node of nodes) poses.moved(node)
  poses.apply(scene, new Map(), noModels(), () => {})
}

const near = (a: readonly number[], b: readonly number[]) => nearAll(a, b, 1e-12)

test('a compiled model gives every node of its file at rest, whatever moved its placement since', () => {
  const { model, spine } = character()
  // A clip, a page or the physics turns the spine: the placement holds the turn, the graph its
  // file's.
  const node = model.getObjectByName('spine')!
  node.quaternion.set(0, 0, 0, 1)
  node.position.set(0, 9, 0)
  poseFrame(model, node)
  assert.deepEqual(spine.position.y, 0.5, 'the graph is never written')
  const { bones } = model.skeleton
  assert.deepEqual(
    bones.map(({ index, name, parent }) => [index, name, parent]),
    [
      [0, 'hips', -1],
      [1, 'spine', 0],
      [2, 'arm', 1],
      [3, 'hand', 2],
      [4, 'body', -1],
    ],
    'each node by its rank, named as a lookup finds it, its parent by rank',
  )
  assert.deepEqual(bones[1].position, [0, 0.5, 0], 'the spine where the file put it')
  assert.ok(near(bones[1].quaternion, [0, 0, Math.SQRT1_2, Math.SQRT1_2]), 'turned as filed')
  assert.deepEqual(
    [bones[0].position, bones[0].scale],
    [
      [0, 1, 0],
      [1, 1, 1],
    ],
  )
  assert.deepEqual(
    [bones[3].position, bones[3].scale],
    [
      [0.25, 0, 0],
      [2, 2, 2],
    ],
  )
})

test('a node whose matrix is its pose rests at its matrix, the graph left as it was', () => {
  const { model, arm } = character()
  const { bones } = model.skeleton
  assert.deepEqual(bones[2].position, [0.3, 0, 0])
  assert.deepEqual(
    [bones[2].quaternion, bones[2].scale],
    [
      [0, 0, 0, 1],
      [1, 1, 1],
    ],
  )
  assert.deepEqual(arm.position.toArray(), [0, 0, 0], 'no field of the graph node written')
})

test('every placement of a record reads the rest its file gave, one skeleton for all', () => {
  const { model } = character()
  const spine = model.getObjectByName('spine')!
  spine.position.set(4, 4, 4)
  poseFrame(model, spine)
  const again = placeModel(model)
  assert.equal(again.skeleton, model.skeleton, 'made once a record')
  assert.deepEqual(again.skeleton.bones[1].position, [0, 0.5, 0], 'not the first one’s pose')
  assert.equal(Object.isFrozen(again.skeleton.bones[1].position), true, 'read only')
})

test('a skin gives its joints by rank, their inverse bind matrices and the nodes it bends', () => {
  const { model, skin } = character()
  const [only, ...more] = model.skeleton.skins
  assert.equal(more.length, 0, 'one skin, met once')
  assert.deepEqual([only.joints, only.nodes], [[0, 1, 3], [4]], 'its mesh drawn by the body')
  assert.equal(only.inverseBindMatrices.length, 48)
  assert.deepEqual([...only.inverseBindMatrices.subarray(44, 48)], [2, 0, 0, 1], 'joint 2')
  assert.deepEqual([...only.inverseBindMatrices.subarray(28, 32)], [1, 0, 0, 1], 'joint 1')
  only.inverseBindMatrices[12] = 99
  assert.equal(skin.skeleton!.boneInverses[12], 0, 'a copy: writing it bends nothing')
})

test('a node draws through a skin when its mesh, or a part it draws, bends by one; a bone does not', () => {
  const { model, skin } = character()
  const skinned = [0, 1, 2, 3, 4, 5].map((index) => model._skinned(index))
  assert.deepEqual(skinned, [false, false, false, false, true, false], 'the body alone; past: none')
  skin.skeleton = undefined
  assert.equal(model._skinned(4), false, 'its mesh bent by none')
})

test('the record of a loaded model holds the ragdoll its scene tables carry, its skeleton gives it', () => {
  const { model } = character()
  const head = { manifestUrl: 'm', metadataUrl: 'm', base: 'b', metadata: {} as never }
  const scene = { ...model.record.scene, worldRoots: [] } as unknown as ExplorerScene
  const none = modelRecord(head, { ...scene, ragdoll: null })
  assert.ok(!('ragdoll' in none.record) && !('ragdoll' in none.record.scene), 'none: left out')
  assert.equal(new LoadedModel(none.record).skeleton.ragdoll, null)
  const ragdoll = Object.freeze({ parts: Object.freeze([]) })
  const { record } = modelRecord(head, { ...scene, ragdoll })
  assert.ok(record.ragdoll === ragdoll && !('ragdoll' in record.scene), 'on the record alone')
  const fitted = new LoadedModel(record)
  assert.equal(fitted.skeleton.ragdoll, ragdoll, 'read as the tables gave it')
  assert.equal(placeModel(fitted).skeleton.ragdoll, ragdoll, 'every placement')
})

test('a bone a socket hangs from is found once and carries it with the animation', () => {
  const { model } = character()
  const hand = model.bone('hand')!
  assert.ok(model.bone('hand') === hand, 'the same node at every call')
  assert.ok(model.bone(3) === hand && model.getObjectByName('hand') === hand, 'by rank, by name')
  const sword = new Object3D()
  hand.add(sword)
  const spine = model.bone('spine')!
  spine.rotation.set(0, 0, 0)
  poseFrame(model, spine)
  model.updateMatrixWorld(true)
  const at = sword.getWorldPosition(new Vector3())
  // Filed, the spine turns the arm up (the hand at 0, 2.05); straightened, the arm goes along x.
  assert.ok(near([at.x, at.y, at.z], [0.55, 1.5, 0]), `the sword follows the hand: ${at.toArray()}`)
  assert.deepEqual(model.skeleton.bones[3].position, [0.25, 0, 0], 'the rest is not the pose')
})

test('a bone is named by its rank, or by a name as the first of its rank bearing it; none else', () => {
  const { model, arm, skin } = character()
  // Two nodes of the file named alike, the hips (rank 0) and the arm (rank 2): the first by rank,
  // as its skeleton lists them. A failure prints a flag, never a whole node.
  arm.name = 'hips'
  const hips = model.bone('hips')
  assert.ok(hips === model.bone(0) && hips !== model.bone(2), 'the hips, not the arm')
  for (const missing of ['nothing', 'Scene', skin.name, 5, -1, 1.5, Number.NaN])
    assert.ok(model.bone(missing) === null, `no bone ${String(missing)}`)
})

test('a skeleton helper draws a line from each node to its parent, following the animation', () => {
  const { model } = character()
  model.position.set(10, 0, 0)
  const lines = helper.skeleton(model)
  // The spine, the arm and the hand hang from a node of the file; the hips and the body do not.
  assert.equal(lines.children.length, 3)
  assert.equal(isHelper(lines), true, 'a mark a pick and a saved scene pass by')
  assert.ok(poseSourceOf(lines) === model, 'drawn as a guide, it follows the model by itself')
  assert.ok(
    lines.children.every(
      (bone) => (bone as Mesh).geometry === (lines.children[0] as Mesh).geometry,
    ),
    'one segment shared',
  )
  const [, arm] = lines.children
  const direction = () => new Vector3(0, 0, 1).applyQuaternion(arm.quaternion).toArray()
  assert.ok(near(arm.position.toArray(), [0, 1.5, 0]), 'from the spine, in the model’s frame')
  assert.ok(near(direction(), [0, 1, 0]) && near([arm.scale.z], [0.3]), 'up to the arm, as filed')
  assert.ok(near(lines.position.toArray(), [10, 0, 0]), 'where the model stands')
  // A clip writes the spine's pose, no frame between: the next update reads it.
  model.getObjectByName('spine')!.rotation.set(0, 0, 0)
  lines.update()
  assert.ok(near(direction(), [1, 0, 0]), `along x once the spine is straight: ${direction()}`)
})

test('a skeleton helper writes nothing on a still frame: no visibility, no pose', () => {
  const { model } = character()
  const lines = helper.skeleton(model)
  let writes = 0
  const shown = Object.getOwnPropertyDescriptor(Object3D.prototype, 'visible')!
  for (const mark of lines.children) {
    Object.defineProperty(mark, 'visible', {
      configurable: true,
      get: () => shown.get!.call(mark) as boolean,
      set: (value: boolean) => (writes++, shown.set!.call(mark, value)),
    })
    for (const held of [mark.position, mark.quaternion, mark.scale] as unknown as Record<
      string,
      unknown
    >[])
      for (const name of ['copy', 'set']) {
        const own = held[name] as (...values: unknown[]) => unknown
        held[name] = (...values: unknown[]) => (writes++, own.apply(held, values))
      }
  }
  lines.update()
  assert.equal(writes, 0, 'a still pose writes nothing')
  model.getObjectByName('spine')!.rotation.set(0, 0, 0)
  lines.update()
  assert.ok(writes > 0, 'a pose that moved is written')
})
