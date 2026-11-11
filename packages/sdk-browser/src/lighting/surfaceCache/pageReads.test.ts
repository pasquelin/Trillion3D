import test from 'node:test'
import assert from 'node:assert/strict'
import { createKeyedHeap } from '../../../../sdk-core/src/lighting/surfaceCache/keyedHeap.ts'
import type { SurfaceCache } from '../../../../sdk-core/src/lighting/surfaceCache/state.ts'
import { createPageReads } from './pageReads.ts'

/** A cache whose page `i` is of the placement `placements[i]`, mapped and drawn unless `pages` says otherwise, at update frame 7. */
function cacheOf(placements: readonly number[], pages: Record<number, object> = {}) {
  const at = (i: number) => ({ physX: 0, physY: 0, pending: false, card: i, ...pages[i] })
  return {
    pages: { length: placements.length, at },
    cards: { at: (card: number) => ({ meshCards: card }) },
    meshCards: { at: (meshCards: number) => ({ placement: placements[meshCards] }) },
    recapture: createKeyedHeap(),
    frame: 7,
  } as unknown as SurfaceCache
}

/** The pages `cache` asks to capture again, in order. */
function owed(cache: SurfaceCache) {
  const pages: number[] = []
  while (cache.recapture.size > 0) {
    pages.push(cache.recapture.top())
    cache.recapture.pop()
  }
  return pages
}

test('a tile landed owes a capture to the pages of the placements whose textures took it, and to none other', () => {
  const reads = createPageReads()
  const cache = cacheOf([0, 1, 1])
  reads.captured(0, 5)
  reads.captured(1, 3)
  reads.captured(2, 3)
  reads.owe(cache, (placement) => (placement === 0 ? 5 : 3))
  assert.deepEqual(owed(cache), [], 'nothing they read landed')
  reads.owe(cache, (placement) => (placement === 0 ? 5 : 4))
  assert.deepEqual(owed(cache).sort(), [1, 2], 'the tiles of placement 1 moved')
})

test('a capture that asked the streaming is owed one once what landed settles, alone, and once', () => {
  const reads = createPageReads()
  const cache = cacheOf([0, 0, 0])
  for (const page of [0, 1, 2]) reads.captured(page, 0)
  reads.asked([1])
  reads.owe(cache, () => 0)
  assert.deepEqual(owed(cache), [1])
  reads.owe(cache, () => 0)
  assert.deepEqual(owed(cache), [], 'the ask was followed')
})

test('a capture since the ask stands for it: it asks for itself', () => {
  const reads = createPageReads()
  const cache = cacheOf([0])
  reads.captured(0, 0)
  reads.asked([0])
  reads.captured(0, 0)
  reads.owe(cache, () => 0)
  assert.deepEqual(owed(cache), [])
})

test('a page not in the atlas, one on its way back, one never captured owe nothing; one already asked keeps its place', () => {
  const reads = createPageReads()
  const cache = cacheOf([0, 0, 0, 0], { 0: { physX: -1 }, 1: { pending: true } })
  for (const page of [0, 1, 3]) reads.captured(page, 0)
  reads.asked([0, 1, 2, 3])
  cache.recapture.add(2, 3)
  reads.owe(cache, () => 0)
  assert.equal(cache.recapture.size, 1)
  assert.equal(cache.recapture.keyOf(3), 2, 'its request keeps its frame')
})

test('a page copied, from another card or from its own finer pages, is owed a capture of its own at once, once, an earlier ask behind it', () => {
  const reads = createPageReads()
  const cache = cacheOf([0, 0, 0])
  reads.captured(0, 0)
  reads.asked([0])
  reads.copied(cache, 0)
  reads.copied(cache, 1)
  assert.deepEqual(
    owed(cache).sort(),
    [0, 1],
    'what its source read is not its to know: asked again at once',
  )
  reads.owe(cache, () => 0)
  assert.deepEqual(owed(cache), [], 'the copy stands for the ask of the capture before it')
  cache.recapture.add(3, 2)
  reads.copied(cache, 2)
  assert.equal(cache.recapture.keyOf(2), 3, 'one already asked keeps its place')
})
