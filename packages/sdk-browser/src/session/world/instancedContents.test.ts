// An instanced mesh in a world's scene: the opening writes its every placement, a placement written
// after reaches its row before the next frame — the frame it moves to another batch too —, and no
// owner writes its rows by hand.
import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import type { PlacementRows } from '../../placement/rows/rows.ts'
import type { Batch } from './batches.ts'
import { createWorldContents } from './contents.ts'
import { contentsLinked } from './contentsLinked.fixture.ts'
import type { ModelSession } from './models/modelJoin.ts'
import { noModels } from './models/models.fixture.ts'

test('the opening writes every placement; one written after reaches its row by the next frame', async () => {
  const scene = object.group()
  const trees = object.instanced(geometry.box(1, 1, 1), undefined, 3)
  for (let at = 0; at < 3; at++) trees.setMatrixAt(at, new Matrix4().makeTranslation(at, 0, 0))
  trees.position.y = 5
  scene.add(trees)
  const { contents, asked, link } = contentsLinked(scene)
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

test('a placement written in the frame its mesh moves to another batch reaches the rows it is drawn from', async () => {
  const scene = object.group()
  const paint = material.meshStandard()
  const trees = object.instanced(geometry.box(1, 1, 1), paint, 3)
  for (let at = 0; at < 3; at++) trees.setMatrixAt(at, new Matrix4().makeTranslation(at, 0, 0))
  scene.add(trees)
  const contents = createWorldContents(scene, createWorldNotices())
  contents.changed(scene)
  await contents.resolve()
  contents.seat()
  contents.plan()
  const held = contents.seats.get(trees)!
  const handed: Batch[] = []
  const session: ModelSession = {
    growsInPlace: () => true,
    growPlacements() {},
    addPlacements: async (source) => void handed.push(source as Batch),
  }
  // A placement written (`link.ts`), then a switch of its paint read before the frame: it moves.
  trees.setMatrixAt(1, new Matrix4().makeTranslation(9, 0, 0))
  contents.instances(trees, 1, 1)
  paint.side = 'double'
  contents.stale(trees)
  await contents.resolve()
  contents.seat(session)
  const [next] = handed
  assert.ok(next?.wearers.has(trees), 'its rows taken hidden in another batch')
  contents.poses.apply(scene, contents.seats, noModels(), () => {})
  assert.equal(contents.seats.get(trees), held, 'drawn from the rows it holds meanwhile')
  const x = (rows: PlacementRows) => rows.matrices[16 + 12]
  assert.deepEqual([x(held.batch.rows!), x(next.rows!)], [9, 9], 'the placement in both')
  contents.cuts.dispose()
})

// Mutant: `moved` or `instances` out of the contents' `entered`, red: 0, where it stood before.
test('nodes gone, moved and back in one turn are drawn where they stand, each instance too (#1787)', async () => {
  const scene = object.group(),
    group = object.group(),
    mesh = object.mesh(geometry.box(1, 1, 1)),
    trees = object.instanced(geometry.box(1, 1, 1), undefined, 2)
  scene.add(group.add(mesh), trees)
  const { contents, link } = contentsLinked(scene)
  scene.traverse((node) => (node._link = link))
  contents.changed(scene)
  const frame = async () => {
    await contents.resolve()
    contents.seat()
    contents.poses.apply(scene, contents.seats, contents.models, () => {})
  }
  await frame()
  contents.plan()
  scene.remove(group, trees)
  group.position.x = 7
  trees.setMatrixAt(1, new Matrix4().makeTranslation(9, 0, 0))
  scene.add(group, trees)
  await frame()
  const x = (of: typeof mesh, at = 0) => {
    const { batch, row } = contents.seats.get(of)!
    return batch.rows!.matrices[(row + at) * 16 + 12]
  }
  assert.deepEqual([x(mesh), x(trees), x(trees, 1)], [7, 0, 9])
  assert.equal(contents.poses.pending, false, 'nothing left to write')
  contents.dispose()
})
