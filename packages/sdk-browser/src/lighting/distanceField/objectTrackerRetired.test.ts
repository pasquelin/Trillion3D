// A class move leaves two roots of one mesh at one world: the generation drawn now and the one it
// replaced, parked for good (`ClusterRoot.retired`). The distance fields' scene places the mesh by
// the drawn one alone, at the move and at the move back, never by the retired one, which would
// leave the object out of the scene.
import test from 'node:test'
import assert from 'node:assert/strict'
import { OBJECT_FLAGS as F } from './layout.ts'
import { createObjectTracker } from './objectTracker.ts'
import { atlas, field, rootAt } from './objectTracker.fixture.ts'
import { rootsRevision, rootWritten, writtenRank } from '../../geometry/selection/rootsRevision.ts'

const visible = (tracker: ReturnType<typeof createObjectTracker>) =>
  (tracker.sourceOf(0).flags & F.visible) !== 0

test('the drawn generation places the mesh, not the retired one before it', () => {
  const retired = { ...rootAt(0), parked: true, retired: true },
    live = rootAt(0)
  const tracker = createObjectTracker(new Map([[0, [field]]]), atlas)
  tracker.sync([retired, live], () => false, 0, 1e9)
  assert.equal(tracker.objects.length, 1, 'one placement')
  assert.equal(tracker.objects[0].root, live, 'placed by the drawn generation')
  assert.ok(visible(tracker), 'in the scene')
})

test('the move back hands the placement to the generation drawn again, the roots as many', () => {
  const first = rootAt(0),
    second = { ...rootAt(0), parked: true, retired: true }
  const roots = [first, second]
  const tracker = createObjectTracker(new Map([[0, [field]]]), atlas)
  tracker.sync(roots, () => false, 0, 1e9, rootsRevision(), writtenRank)
  assert.equal(tracker.objects[0].root, first)
  // The move back: the first retired, the second drawn again, each write heard.
  Object.assign(first, { parked: true, retired: true })
  Object.assign(second, { parked: false, retired: false })
  rootWritten(0)
  rootWritten(1)
  tracker.sync(roots, () => false, 0, 1e9, rootsRevision(), writtenRank)
  assert.equal(tracker.objects[0].root, second, 'placed by the generation drawn again')
  assert.ok(visible(tracker), 'still in the scene')
})
