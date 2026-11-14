// The roots the depth hid stand for the main view while its roots and its view are those the test was made for: a cut of the view
// leaves none of the view before out of the new one's images, a verdict that comes back late included.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { hzbOccludedRanks, setHzbOccludedRanks } from './occludedRoots.ts'

/** A runtime as the verdict reads it: its root index's revision and the main view's temporal revision. */
const runtime = () =>
  ({
    layout: { rootIndex: { revision: 0 } },
    run: { gate: { temporalRevision: 0 } },
  }) as unknown as WebgpuPagesRuntime

test('a verdict stands while the view is the one it tested, none from the cut on, a late one of the view before neither', () => {
  const rt = runtime()
  setHzbOccludedRanks(rt, [1, 4], 0)
  assert.deepEqual(hzbOccludedRanks(rt), [1, 4])
  ;(rt.run.gate as { temporalRevision: number }).temporalRevision = 1
  assert.equal(hzbOccludedRanks(rt), undefined, 'the cut draws every root')
  setHzbOccludedRanks(rt, [2], 0)
  assert.equal(hzbOccludedRanks(rt), undefined, 'a test of the view before, come back late')
  setHzbOccludedRanks(rt, [3], 1)
  assert.deepEqual(hzbOccludedRanks(rt), [3], 'the new view’s own')
})

test('a verdict of another root index stands for nothing; none clears it', () => {
  const rt = runtime()
  setHzbOccludedRanks(rt, [1], 0)
  ;(rt.layout.rootIndex as { revision: number }).revision = 1
  assert.equal(hzbOccludedRanks(rt), undefined)
  setHzbOccludedRanks(rt, [1], 0)
  setHzbOccludedRanks(rt, [], 0)
  assert.equal(hzbOccludedRanks(rt), undefined)
})
