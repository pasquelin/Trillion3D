// A whole read of the roots that finds them as they stood — another epoch, the same roots —
// allocates nothing, whatever they place: a mesh's tiles, a field built at run time, an HLOD
// cell's stand-in. What they want is listed and found by numbers, in arrays the tracker keeps and
// writes over (`placedIndex.ts`): no key is spelled and no table made, for a root or a placement.
// Measured as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first).
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { placingEveryKind } from './objectTracker.fixture.ts'

test('a whole read of the roots as they stood allocates nothing, whatever they place', () => {
  const { tracker, roots, moving } = placingEveryKind()
  const placed = tracker.objects.length
  let epoch = 0
  const bytes = grown(() => tracker.sync(roots, moving, ++epoch, 1e9), [tracker.sync])
  assert.equal(placed, 96, 'two tiles of each compiled root, a field of each other')
  assert.equal(tracker.objects.length, placed, 'the same placements')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} reads`)
})
