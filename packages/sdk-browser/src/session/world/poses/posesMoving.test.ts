// The rows a mesh moves to while it is drawn from another — another geometry, another material —
// are written at its pose as they are taken, hidden (`writeHidden`): the placements an instanced
// mesh wrote since the last frame stay the row it is drawn from's to take at the frame's write.
// They follow the mesh till its hand-over, hidden, written and sent with the row it is drawn from
// at each frame it moves (`writeMoves`): its world, its placements, its parent's world, which no
// composition sends alone meanwhile.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { Matrix4 } from '../../../../../sdk-core/src/world/math/matrix4.ts'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import { createPlacementRows, type PlacementRows } from '../../../placement/rows/rows.ts'
import type { Seat } from '../batches.ts'
import { noModels } from '../models/models.fixture.ts'
import { createWorldPoses } from './poses.ts'
import type { PoseComposer } from './poseState.ts'
import { eachRun } from './rowRuns.fixture.ts'

/** A seat on rows of its own, `count` of them, from `row`. */
const seatOn = (count: number, row = 0) =>
  ({ batch: { rows: createPlacementRows(count) }, row }) as unknown as Seat

/** Where placement `at` of `seat` stands on x, and whether it is drawn. */
const rowOf = ({ batch, row }: Seat, at = 0) => {
  const { matrices, live } = batch.rows!
  return [matrices[(row + at) * 16 + 12], live[row + at]]
}

test('the rows an instanced mesh moves to, written as they are taken, leave the placements written since the last frame to the rows it is drawn from', () => {
  const trees = object.instanced(geometry.box(1, 1, 1), undefined, 4)
  for (let at = 0; at < 4; at++) trees.setMatrixAt(at, new Matrix4().makeTranslation(at, 0, 0))
  const scene = object.group().add(trees)
  const drawn = seatOn(4),
    next = seatOn(4)
  const poses = createWorldPoses()
  const frame = () =>
    poses.apply(scene, new Map<Mesh, Seat>([[trees, drawn]]), noModels(), () => {})
  poses.writeSeat(trees, drawn, true)
  frame()
  // A placement written, then the mesh given another batch before the frame (`contents.ts`).
  trees.setMatrixAt(3, new Matrix4().makeTranslation(9, 0, 0))
  poses.instances(trees, 3, 3)
  poses.writeHidden(trees, next)
  assert.deepEqual(rowOf(next, 3), [9, 0], 'the row it moves to at its pose, hidden')
  frame()
  assert.deepEqual(rowOf(drawn, 3), [9, 1], 'the row it is drawn from takes the placement')
  // Its count written — every placement marked —, then given another batch: the same.
  trees.count = 2
  poses.instances(trees, 0, 3)
  poses.writeHidden(trees, next)
  frame()
  assert.deepEqual(
    [rowOf(drawn, 1), rowOf(drawn, 2), rowOf(drawn, 3)],
    [
      [1, 1],
      [2, 0],
      [9, 0],
    ],
    'the rows it is drawn from past its count hidden',
  )
})

/** `mesh`, under `root` in a scene, drawn from `drawn` while it moves to `next` (`Holds.movesOf`):
 *  the poses that write it, and a frame's write under `composer`, the rows of each run it sends
 *  noted (`sent`). */
function moving(
  mesh: Mesh,
  drawn: Seat,
  next: Seat,
  composer?: PoseComposer,
  root: Object3D = mesh,
) {
  const scene = object.group().add(root)
  const seats = new Map<Mesh, Seat>([[mesh, drawn]])
  const poses = createWorldPoses({ movesOf: (each) => (each === mesh ? [next] : []) })
  const sent: [PlacementRows, number][] = []
  const told = eachRun((rows, from, to) => {
    for (let row = from; row <= to; row++) sent.push([rows, row])
  })
  const frame = () => {
    sent.length = 0
    poses.apply(scene, seats, noModels(), told, composer)
  }
  /** Whether the last frame sent row `at` of `seat`. */
  const sends = ({ batch, row }: Seat, at = 0) =>
    sent.some(([rows, index]) => rows === batch.rows && index === row + at)
  return { poses, frame, sends }
}

test('the row a mesh moves to follows it, hidden, written and sent with the row it is drawn from at each frame it moves', () => {
  const cube = object.mesh(geometry.box(1, 1, 1))
  const drawn = seatOn(4, 1),
    next = seatOn(2, 1)
  const { poses, frame, sends } = moving(cube, drawn, next)
  for (const x of [1, 2, 3]) {
    cube.position.set(x, 0, 0)
    poses.moved(cube)
    frame()
    assert.deepEqual(
      [rowOf(drawn), rowOf(next)],
      [
        [x, 1],
        [x, 0],
      ],
      `at ${x}: both where it stands`,
    )
    // Sent, the poses the last image drew follow it: its first image on it moves it a frame's way.
    assert.ok(sends(next), `at ${x}: the row it moves to sent`)
  }
})

test('the rows an instanced mesh moves to follow its world and its placements, hidden, while its composition sends its world alone', () => {
  const trees = object.instanced(geometry.box(1, 1, 1), undefined, 2)
  for (let at = 0; at < 2; at++) trees.setMatrixAt(at, new Matrix4().makeTranslation(at, 0, 0))
  const drawn = seatOn(2),
    next = seatOn(2)
  const composer: PoseComposer = { key: {}, epoch: 0, link: () => {} }
  const { poses, frame, sends } = moving(trees, drawn, next, composer)
  poses.moved(trees)
  frame()
  assert.deepEqual(rowOf(next, 1), [1, 0], 'written whole with it, hidden')
  trees.position.set(5, 0, 0)
  poses.moved(trees)
  frame()
  assert.equal(rowOf(drawn, 1)[0], 1, 'the rows it is drawn from composed by the session')
  assert.deepEqual(
    [rowOf(next, 0), rowOf(next, 1)],
    [
      [5, 0],
      [6, 0],
    ],
    'those it moves to at its world',
  )
  assert.ok(sends(next, 0) && sends(next, 1))
  trees.setMatrixAt(1, new Matrix4().makeTranslation(2, 0, 0))
  poses.instances(trees, 1, 1)
  frame()
  assert.deepEqual(
    [rowOf(drawn, 1), rowOf(next, 1)],
    [
      [7, 1],
      [7, 0],
    ],
    'a placement written in both',
  )
})

test('a parent whose child moves to another row is not composed while it waits: that row follows the parent', () => {
  const parent = object.group(),
    child = object.mesh(geometry.box(1, 1, 1))
  parent.add(child)
  const drawn = seatOn(1),
    next = seatOn(1)
  const linked: unknown[] = []
  const composer: PoseComposer = { key: {}, epoch: 0, link: (node) => void linked.push(node) }
  const { poses, frame } = moving(child, drawn, next, composer, parent)
  poses.moved(parent)
  frame()
  assert.deepEqual(linked, [], 'its children not linked')
  parent.position.set(4, 0, 0)
  poses.moved(parent)
  frame()
  assert.deepEqual(
    [rowOf(drawn), rowOf(next)],
    [
      [4, 1],
      [4, 0],
    ],
    'both rows where the parent took them',
  )
})
