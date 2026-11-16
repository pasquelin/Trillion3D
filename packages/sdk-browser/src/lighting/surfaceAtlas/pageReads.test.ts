import test from 'node:test'
import assert from 'node:assert/strict'
import { createKeyedHeap } from '../../../../sdk-core/src/lighting/surfaceAtlas/keyedHeap.ts'
import type { SurfaceAtlas } from '../../../../sdk-core/src/lighting/surfaceAtlas/state.ts'
import { createPageReads } from './pageReads.ts'

/** A cache whose page `i` is of the placement `placements[i]`, mapped and drawn unless `pages` says otherwise — `null` for a hole an imprint
 *  let go left —, at update frame 7. */
function cacheOf(placements: readonly number[], pages: Record<number, object | null> = {}) {
  const at = (i: number) => ({ physX: 0, physY: 0, pending: false, imprint: i, ...pages[i] })
  return {
    pages: { length: placements.length, at, has: (i: number) => pages[i] !== null },
    imprints: { at: (imprint: number) => ({ meshImprints: imprint }) },
    meshImprints: { at: (meshImprints: number) => ({ placement: placements[meshImprints] }) },
    recapture: createKeyedHeap(),
    frame: 7,
  } as unknown as SurfaceAtlas
}

/** The pages `cache` asks to capture again, in order. */
function owed(cache: SurfaceAtlas) {
  const pages: number[] = []
  while (cache.recapture.size > 0) {
    pages.push(cache.recapture.top())
    cache.recapture.pop()
  }
  return pages
}

test('a tile landed owes a capture to the pages of the placements whose textures took it, and to none other', () => {
  const cache = cacheOf([0, 1, 1])
  const reads = createPageReads(cache)
  reads.captured(0, 5)
  reads.captured(1, 3)
  reads.captured(2, 3)
  reads.owe((placement) => (placement === 0 ? 5 : 3))
  assert.deepEqual(owed(cache), [], 'nothing they read landed')
  reads.owe((placement) => (placement === 0 ? 5 : 4))
  assert.deepEqual(owed(cache).sort(), [1, 2], 'the tiles of placement 1 moved')
})

test('a capture that asked the streaming is owed one once what landed settles, alone, and once', () => {
  const cache = cacheOf([0, 0, 0])
  const reads = createPageReads(cache)
  for (const page of [0, 1, 2]) reads.captured(page, 0)
  reads.asked(1)
  reads.owe(() => 0)
  assert.deepEqual(owed(cache), [1])
  reads.owe(() => 0)
  assert.deepEqual(owed(cache), [], 'the ask was followed')
})

test('a capture since the ask stands for it: it asks for itself', () => {
  const cache = cacheOf([0])
  const reads = createPageReads(cache)
  reads.captured(0, 0)
  reads.asked(0)
  reads.captured(0, 0)
  reads.owe(() => 0)
  assert.deepEqual(owed(cache), [])
})

test('a page not in the atlas, one on its way back, one never captured owe nothing; one already asked keeps its place', () => {
  const cache = cacheOf([0, 0, 0, 0], { 0: { physX: -1 }, 1: { pending: true } })
  const reads = createPageReads(cache)
  for (const page of [0, 1, 3]) reads.captured(page, 0)
  for (const page of [0, 1, 2, 3]) reads.asked(page)
  cache.recapture.add(2, 3)
  reads.owe(() => 0)
  assert.equal(cache.recapture.size, 1)
  assert.equal(cache.recapture.keyOf(3), 2, 'its request keeps its frame')
})

test('a page copied, from another imprint or from its own finer pages, is owed a capture of its own at once, once, an earlier ask behind it', () => {
  const cache = cacheOf([0, 0, 0])
  const reads = createPageReads(cache)
  reads.captured(0, 0)
  reads.asked(0)
  reads.copied(0)
  reads.copied(1)
  assert.deepEqual(
    owed(cache).sort(),
    [0, 1],
    'what its source read is not its to know: asked again at once',
  )
  reads.owe(() => 0)
  assert.deepEqual(owed(cache), [], 'the copy stands for the ask of the capture before it')
  cache.recapture.add(3, 2)
  reads.copied(2)
  assert.equal(cache.recapture.keyOf(2), 3, 'one already asked keeps its place')
})

test('an ask that maps after what landed was followed since its capture is owed at once; one that maps before waits for the follow', () => {
  const cache = cacheOf([0, 0])
  const reads = createPageReads(cache)
  reads.captured(0, 0)
  reads.captured(1, 0)
  reads.asked(1)
  assert.deepEqual(owed(cache), [], 'its follow is to come')
  reads.owe(() => 0)
  assert.deepEqual(owed(cache), [1])
  reads.asked(0)
  assert.deepEqual(owed(cache), [0], 'the follow came before its ask, and may be the last')
  reads.captured(0, 0)
  reads.asked(0)
  assert.deepEqual(owed(cache), [], 'a capture since that follow waits for the next')
})

test('a hole an imprint let go left among the pages owes nothing, and is passed over', () => {
  const cache = cacheOf([0, 0, 0], { 1: null })
  const reads = createPageReads(cache)
  for (const page of [0, 1, 2]) reads.captured(page, 0)
  reads.owe(() => 0)
  reads.asked(1)
  reads.owe(() => 1)
  assert.deepEqual(owed(cache).sort(), [0, 2], 'the pages held whose textures took tiles')
})
