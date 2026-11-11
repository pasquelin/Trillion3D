// A copy its world holds hidden till it draws whole (`PoseState.held`, `../leaving.ts`) is written
// hidden by every write that reaches it — an instanced mesh, or a model's instances, under a group
// that moves each frame while placements of it are written —, never drawn beside what it replaces;
// let go of, it is drawn at the next write.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { Matrix4 } from '../../../../../sdk-core/src/world/math/matrix4.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { SceneLink } from '../../../../../sdk-core/src/world/object/sceneLink.ts'
import { createWorldBatches } from '../batches.ts'
import { cutOf, entry, wear } from '../batches.fixture.ts'
import { createWorldRanks } from '../ranks.ts'
import { createWorldModels } from '../models/models.ts'
import { loadedModel, meshLinks, noModels } from '../models/models.fixture.ts'
import { answerModelInstances } from '../models/modelInstances.ts'
import { createWorldPoses } from './poses.ts'
import type { PoseComposer } from './poseState.ts'

answerModelInstances()

/** `node` under a group of a scene, a world's poses holding it, as a session composing them reads
 *  them: a frame moves the group and writes placements 0 and 1 of `node`. */
function held(
  node: Object3D,
  apply: (scene: Object3D, poses: Poses, composer: PoseComposer) => void,
) {
  const group = object.group(),
    scene = object.group().add(group)
  group.add(node)
  scene.updateMatrixWorld(true)
  const hidden = new Set<Object3D>([node])
  const poses = createWorldPoses({ held: hidden })
  const instances = (at: Object3D, from: number, to: number) => poses.instances(at, from, to)
  node._link = { instances, pose: () => {} } as Partial<SceneLink> as SceneLink
  const composer: PoseComposer = { key: scene, epoch: 0, link: () => {} }
  const frame = () => {
    group.position.x += 1
    poses.moved(group)
    poses.instances(node, 0, 1)
    apply(scene, poses, composer)
  }
  return { hidden, frame }
}

type Poses = ReturnType<typeof createWorldPoses>

test('a held instanced mesh under a moving group is written hidden, its placements too, till let go', () => {
  const trees = object.instanced(geometry.box(1, 1, 1), undefined, 3)
  for (let at = 0; at < 3; at++) trees.setMatrixAt(at, new Matrix4().makeTranslation(at, 0, 0))
  const batches = createWorldBatches(() => {}, wear, createWorldRanks())
  batches.seat(trees, cutOf('box'), entry)
  batches.reopen()
  const rows = batches.seats.get(trees)!.batch.rows!
  const { hidden, frame } = held(trees, (scene, poses, composer) =>
    poses.apply(scene, batches.seats, noModels(), () => {}, composer),
  )
  for (let k = 0; k < 3; k++) {
    frame()
    assert.deepEqual([...rows.live.subarray(0, 3)], [0, 0, 0], `frame ${k}: hidden`)
  }
  hidden.clear()
  frame()
  assert.deepEqual([...rows.live.subarray(0, 3)], [1, 1, 1], 'drawn once let go')
})

test('held copies of a model under a moving group are written hidden, those written too, till let go', () => {
  const { loaded } = loadedModel(meshLinks(1))
  const grass = object.instances(loaded, { capacity: 3 })
  const models = createWorldModels(createWorldRanks())
  const { rows } = models.drawsOf(grass).rowed[0]!
  const { hidden, frame } = held(grass, (scene, poses, composer) =>
    poses.apply(scene, new Map(), models, () => {}, composer),
  )
  for (let k = 0; k < 3; k++) {
    frame()
    assert.deepEqual([...rows.live.subarray(1, 4)], [0, 0, 0], `frame ${k}: hidden`)
  }
  hidden.clear()
  frame()
  assert.deepEqual([...rows.live.subarray(1, 4)], [1, 1, 1], 'drawn once let go')
})
