// The rows a mesh moves to while it is drawn from another — another geometry, another material —
// are written at its pose as they are taken, hidden (`writeHidden`): the placements an instanced
// mesh wrote since the last frame stay the row it is drawn from's to take at the frame's write.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { Matrix4 } from '../../../../../sdk-core/src/world/math/matrix4.ts'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import { createPlacementRows } from '../../../placement/rows/rows.ts'
import type { Seat } from '../batches.ts'
import { noModels } from '../models/models.fixture.ts'
import { createWorldPoses } from './poses.ts'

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
