import test from 'node:test'
import assert from 'node:assert/strict'
import { PerformanceObserver } from 'node:perf_hooks'
// A playing sequence allocates nothing per frame: 190 tracks — numbers, transforms, booleans,
// enums, colours — over 20 000 frames once warm, no collection runs and the heap grows by less
// than one boxed number a frame for the whole sequence (what it grows by is the compiler's own
// bookkeeping); one boxed number a track a frame would be 45 MB here, and collections. What the
// tracks write into is heard by nobody, so the bound reads the sequence alone: the engine's own
// write paths (a node's `bindPose` listener, an `Euler`'s angles) allocate apart from it, as for
// any page write.
import { loadSequence, looseNode } from './sequenceLoad.fixture.ts'
import { gcOf } from '../../runtime/collect.fixture.ts'

const FRAME = 1 / 60
const FRAMES = 20_000

test('190 tracks played frame after frame allocate nothing', async () => {
  const { sequence } = loadSequence(
    { node: looseNode, turns: false },
    (track) => track.kind !== 'event',
  )
  for (let frame = 0; frame < 4000; frame++) sequence.update(FRAME)
  // The load's and the warm-up's garbage collected first: a collection they left due, or one the
  // heap's own idle work starts while the observer waits, is no allocation of the frames. Only a
  // collection that starts while the frames run counts.
  gcOf()()
  let collections = 0,
    start = Infinity,
    end = -Infinity
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries())
      if (entry.startTime >= start && entry.startTime <= end) collections++
  })
  observer.observe({ entryTypes: ['gc'] })
  const before = process.memoryUsage().heapUsed
  start = performance.now()
  for (let frame = 0; frame < FRAMES; frame++) sequence.update(FRAME)
  end = performance.now()
  const grown = process.memoryUsage().heapUsed - before
  await new Promise((resolve) => setTimeout(resolve, 50))
  observer.disconnect()
  assert.equal(collections, 0, 'no collection while the frames ran')
  assert.ok(grown < 16 * FRAMES, `the heap grew ${grown} bytes over ${FRAMES} frames`)
  assert.ok(sequence.time > 0 && sequence.playing, 'it played, lap after lap')
})
