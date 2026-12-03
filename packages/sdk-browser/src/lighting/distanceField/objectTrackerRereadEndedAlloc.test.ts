// A whole read of the roots that finds them as they stood allocates nothing on the engine's own path, the builds that end followed
// (`EndedFields`, `frame.ts`), no root awaiting its field: the trees awaited are written over, never cleared — `Map.clear` makes a
// table anew even for an empty map, 152 bytes a read (#1606). Measured as the optimiser compiles it, escape analysis off, on a
// process of its own (`heapGrowth.fixture.ts`, imported first); `objectTrackerRereadAlloc.test.ts` measures the path without them,
// `objectTrackerRereadAwaitedAlloc.test.ts` the path with roots awaiting.
// Mutant, red: `if (awaited.byTree.size) awaited.byTree.forEach(awaited.stale)` as `awaited.byTree.clear()`.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { placingEveryKind } from './objectTracker.fixture.ts'
import { noneEnding } from './objectTrackerEnded.fixture.ts'

const ended = noneEnding()

test('a whole read of the roots as they stood, the builds followed and none awaited, allocates nothing', () => {
  const { tracker, roots, moving } = placingEveryKind(ended)
  const placed = tracker.objects.length
  let epoch = 0
  const bytes = grown(() => tracker.sync(roots, moving, ++epoch, 1e9), [tracker.sync])
  assert.equal(placed, 96, 'two tiles of each compiled root, a field of each other')
  assert.equal(tracker.objects.length, placed, 'the same placements')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} reads`)
})
