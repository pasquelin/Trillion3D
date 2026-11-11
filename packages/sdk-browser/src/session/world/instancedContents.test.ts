// An instanced mesh in a world's scene: the opening writes its every placement, a placement written
// after reaches its row before the next frame, and no owner writes its rows by hand.
import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import { createWorldContents } from './contents.ts'
import { createWorldLink } from './link.ts'
import { noModels } from './models/models.fixture.ts'

test('the opening writes every placement; one written after reaches its row by the next frame', async () => {
  const scene = object.group()
  const trees = object.instanced(geometry.box(1, 1, 1), undefined, 3)
  for (let at = 0; at < 3; at++) trees.setMatrixAt(at, new Matrix4().makeTranslation(at, 0, 0))
  trees.position.y = 5
  scene.add(trees)
  const contents = createWorldContents(scene, createWorldNotices())
  const lights = { boundsMoved() {}, held: null, holds: () => false }
  const asked = { frames: 0 }
  const link = createWorldLink({
    ...{ contents, lights: lights as never, relight() {}, repicture() {}, schedule() {}, sky() {} },
    notices: { say() {} },
    invalidate: () => void asked.frames++,
  })
  contents.changed(scene)
  await contents.resolve()
  contents.seat()
  contents.plan()
  const seat = contents.seats.get(trees)!
  const at = (row: number) => [...seat.batch.rows!.matrices.subarray(row * 16 + 12, row * 16 + 14)]
  assert.deepEqual(
    [0, 1, 2].map(at),
    [
      [0, 5],
      [1, 5],
      [2, 5],
    ],
    'every placement at its world',
  )
  // Written once the world holds it: its row follows before the next frame, a frame asked.
  trees._link = link
  trees.setMatrixAt(1, new Matrix4().makeTranslation(9, 0, 0))
  assert.equal(asked.frames, 1)
  contents.poses.apply(scene, contents.seats, noModels(), () => {})
  assert.deepEqual(at(1), [9, 5])
  assert.equal(link.seat!(trees), null, 'no owner writes its rows by hand')
  // A hand write names its runs; one named after its `needsUpdate` is spent with that write.
  trees.instanceMatrix.array.set(new Matrix4().makeTranslation(8, 0, 0).elements, 2 * 16)
  trees.instanceMatrix.needsUpdate = true
  trees.instanceMatrix.addUpdateRange(0, 16)
  contents.poses.apply(scene, contents.seats, noModels(), () => {})
  assert.deepEqual(at(2), [8, 5])
  assert.equal(trees.instanceMatrix.updateRanges.length, 0)
  trees.instanceMatrix.array.set(new Matrix4().makeTranslation(7, 0, 0).elements, 1 * 16)
  trees.instanceMatrix.needsUpdate = true
  contents.poses.apply(scene, contents.seats, noModels(), () => {})
  assert.deepEqual(at(1), [7, 5], 'the next names every placement')
})
