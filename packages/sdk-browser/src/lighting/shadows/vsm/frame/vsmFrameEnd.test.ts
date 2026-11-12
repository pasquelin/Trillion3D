// A shadow frame end stands only once the queue takes the part of the image that carries it: an
// image dropped after its plan — abandoned, its encode thrown, refused by the queue — ran none of
// the frame, so the cache keeps no frame of it, its pages forgotten and every light drawn uncached
// at the next frame; one the queue took is kept as it always was.
import test from 'node:test'
import assert from 'node:assert/strict'
import { commitSubmitted, dropSubmitted } from '../../../../gpu/core/frameRetire.ts'
import { VsmCacheManager } from '../cacheManager.ts'
import { createVsmSettle } from '../../../../frame/backend/state/vsmSettle.ts'
import { createVsmProjectionHold } from './vsmProjectionHold.ts'
import { createVsmEngineStats } from './vsmStats.ts'
import type { EngineVsm } from './engineVsm.ts'
import { finishVsmFrame } from './vsmFrameEnd.ts'

/** A set that kept a frame of its sun's maps and projected its mask from it, then planned another
 *  frame and recorded its end into `encoder`; what the next frame finds of the cache. */
function endedFrame(encoder: GPUCommandEncoder) {
  const cache = new VsmCacheManager()
  const sun = cache.lightEntryFor('sun', 1)
  sun.markRendered(1)
  cache.keepFrameForNext({ mapCount: 4, sunBase: 0 })
  const hold = createVsmProjectionHold()
  const mask = {}
  hold.held(mask)
  hold.keep()
  let swaps = 0
  const plan = { projectionCount: 4, sunBase: 0, overflow: false, lights: [], uncachedDrawn: false }
  const shadows = { shadowAccumulateStats: 0, shadowPrefilteredDistantHistoryBlendFactor: 0 }
  const vsm = {
    plan,
    renderedPlan: plan,
    state: { cache, maps: { shadows } },
    res: { layout: { cacheEnabled: true }, prevFrameKept: true, swapFrames: () => void swaps++ },
    feedback: { encode() {} },
    accumulate: { encode() {} },
    countersOn: false,
    settle: createVsmSettle(),
    stats: createVsmEngineStats(),
    overflow: { drain() {} },
    projectionHold: hold,
  } as unknown as EngineVsm
  const rt = { lights: { vsm }, run: { frame: 2 }, diag: { engineDiagnostic() {} } }
  finishVsmFrame(rt as never, encoder)
  return () => ({
    previous: cache.prevFrame,
    uncached: sun.isInvalidated(),
    kept: vsm.res.prevFrameKept,
    held: hold.held(mask),
    swaps,
  })
}

test('a frame end the queue takes is kept: its frame is the previous one, its pages and mask held', () => {
  const encoder = {} as GPUCommandEncoder
  const found = endedFrame(encoder)
  commitSubmitted(encoder)
  assert.deepEqual(found(), {
    previous: { mapCount: 4, sunBase: 0 },
    uncached: false,
    kept: true,
    held: true,
    swaps: 1,
  })
})

test('a frame end whose image is dropped unsubmitted leaves no frame the GPU never ran: its pages are forgotten', () => {
  const encoder = {} as GPUCommandEncoder
  const found = endedFrame(encoder)
  dropSubmitted(encoder)
  assert.deepEqual(
    found(),
    { previous: null, uncached: true, kept: false, held: false, swaps: 1 },
    'no previous frame, every light uncached, no buffer read as the previous frame, the mask projected again',
  )
})
