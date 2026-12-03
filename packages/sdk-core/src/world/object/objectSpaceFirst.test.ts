// The space's first object is let go of as any other: the hook the space calls when it grows
// (`TransformTree.grew`, `objectPose.ts`) holds no object. Made in the scope of the first object's
// pose, it kept that object for good, and all it reached — a world's camera, and the whole world
// the camera was linked to. Alone in its file, so its object is the first the process makes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from './object3d.ts'
import { collectUntil } from '../../runtime/collect.fixture.ts'

test('the first object of the space, dropped, is collected; the space grows on, its poses following', async () => {
  const first = (() => new WeakRef(new Object3D()))()
  assert.ok(await collectUntil(() => !first.deref(), 50, 5), 'the first object collected')
  const before = new Object3D()
  const slots = Object3D._treeOf(before).position.length / 3
  const grown = Array.from({ length: slots + 64 }, () => new Object3D())
  const store = Object3D._treeOf(before).position
  assert.ok(store.length / 3 >= slots + 64, 'the space grew')
  assert.equal(before.position.elements.buffer, store.buffer, 'a pose views the grown store')
  assert.equal(grown.length, slots + 64)
})
