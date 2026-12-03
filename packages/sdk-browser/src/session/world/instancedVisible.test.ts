// A placement of an instanced mesh hidden (`setVisibleAt`): its row parked — culled as one past
// the count, every pass skipping it (`rowParked`) — and the others drawn; the write reaches the
// world as that placement's alone, its row the only one written and sent, composed or not; a whole
// write of the mesh keeps it parked, and shown again it is drawn.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'
import type { SceneLink } from '../../../../sdk-core/src/world/object/sceneLink.ts'
import { createWorldBatches } from './batches.ts'
import { cutOf, entry, wear } from './batches.fixture.ts'
import { createWorldRanks } from './ranks.ts'
import { createWorldPoses } from './poses/poses.ts'
import { noModels } from './models/models.fixture.ts'
import { eachRun } from './poses/rowRuns.fixture.ts'
import type { PoseComposer } from './poses/poseState.ts'

/** Four lamps of an instanced mesh, each a step along x, seated in a world's batches and linked to
 *  its poses, as a world links a mesh it holds; `frame()` writes what changed, the runs of rows
 *  sent kept (`sent`), through `composer` when given. */
function lamps(composer?: PoseComposer) {
  const mesh = object.instanced(geometry.box(1, 1, 1), undefined, 4)
  for (let at = 0; at < 4; at++) mesh.setMatrixAt(at, new Matrix4().makeTranslation(at, 0, 0))
  const scene = object.group().add(mesh)
  const batches = createWorldBatches(() => {}, wear, createWorldRanks())
  batches.seat(mesh, cutOf('box'), entry)
  batches.reopen()
  const seat = batches.seats.get(mesh)!
  const poses = createWorldPoses()
  mesh._link = {
    pose: (node: never) => poses.moved(node),
    instances: (node: never, from: number, to: number) => poses.instances(node, from, to),
  } as unknown as SceneLink
  const sent: number[][] = []
  const frame = () => {
    sent.length = 0
    const send = eachRun((_, from, to) => void sent.push([from, to]))
    poses.apply(scene, batches.seats, noModels(), send, composer)
  }
  poses.moved(mesh)
  frame()
  const drawn = () => [...seat.batch.rows!.live.subarray(0, 4)]
  // Every row written: its four.
  return { mesh, poses, frame, sent, drawn, whole: [0, 3] }
}

test('a hidden placement parks its row alone: the others drawn, its row the only one sent', () => {
  const { mesh, poses, frame, sent, drawn, whole } = lamps()
  assert.deepEqual([drawn(), sent], [[1, 1, 1, 1], [whole]])
  mesh.setVisibleAt(1, false)
  assert.ok(poses.pending, 'a frame is owed')
  frame()
  assert.deepEqual([drawn(), sent], [[1, 0, 1, 1], [[1, 1]]])
  // Written whole — moved —, it stays parked; shown again, it is drawn, its row alone sent.
  mesh.position.x = 5
  frame()
  assert.deepEqual([drawn(), sent], [[1, 0, 1, 1], [whole]])
  mesh.setVisibleAt(1, true)
  frame()
  assert.deepEqual([drawn(), sent], [[1, 1, 1, 1], [[1, 1]]])
  // Hidden or shown, a placement past the count is drawn by none.
  mesh.count = 3
  mesh.setVisibleAt(3, false)
  mesh.setVisibleAt(3, true)
  frame()
  assert.deepEqual(drawn(), [1, 1, 1, 0])
})

test('composed, a hidden placement writes its row alone and links it alone', () => {
  const linked: { links: number; whole: boolean }[] = []
  const composer: PoseComposer = {
    key: {},
    epoch: 0,
    link: (_node, _world, links, whole) => void linked.push({ links: links.length, whole }),
  }
  const { mesh, frame, sent, drawn, whole } = lamps(composer)
  assert.deepEqual([linked, sent], [[{ links: 4, whole: true }], [whole]])
  linked.length = 0
  mesh.setVisibleAt(2, false)
  frame()
  assert.deepEqual([drawn(), sent, linked], [[1, 1, 0, 1], [[2, 2]], [{ links: 1, whole: false }]])
})
