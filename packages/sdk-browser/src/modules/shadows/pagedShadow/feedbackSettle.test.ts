// The budget feedback that lands once a view settled and moves the resolution bias the next plan reads
// is a cause of the maps' settle until a plan reads it (`landPoolFeedback`, `notePagedShadowBias`). Red at the
// base: a view held before the feedback of its last frame landed — its count landed first and said no
// page was drawn: the cache off, maps that keep nothing, a pool short of the pages it is asked —
// stayed held at the old bias, the pages it was short of never asked again.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createPagedShadowViewSettles,
  notePagedShadowFrame,
  stampPagedShadowStats,
  pagedShadowArrived,
  pagedShadowUnsettled,
  type PagedShadowSettle,
} from '../../../frame/backend/state/pagedShadowSettle.ts'
import { PagedShadowCacheManager } from './cacheManager.ts'
import { PAGED_SHADOW_FEEDBACK_POOL } from '../../../lighting/shadows/pagedShadow/constants.ts'
import { landPoolFeedback } from '../../../lighting/shadows/pagedShadow/feedbackReadback.ts'
import type { PagedShadowFramePlan } from './frameSetup.ts'
import { PagedShadowOverflowLog } from './overflowLog.ts'

const PLAN = {
  uncachedDrawn: false,
  overflow: false,
  projectionCount: 1,
} as unknown as PagedShadowFramePlan

/** The settles of one view whose plans of frames 1 and 5 used the bias `lodBias`, the count of the
 *  last landed with no page drawn of maps that keep theirs: settled, with the counters and without. */
function settled(lodBias: number) {
  const settles = createPagedShadowViewSettles(() => ''),
    settle = settles.current
  const copy = {} as GPUBuffer
  for (const frame of [1, 5]) notePagedShadowFrame(settle, frame, PLAN, 0, lodBias, true)
  stampPagedShadowStats(settle, copy, 5)
  settles.land(copy, 0, 12)
  return settles
}

/** Whether the maps are unsettled with the counters and without, and not arrived. */
const waits = (settle: PagedShadowSettle) => [
  pagedShadowUnsettled(settle, true),
  pagedShadowUnsettled(settle, false),
  !pagedShadowArrived(settle, true),
]

/** The readback of a frame drawn at the bias `lastBias` with `freePages` free and no overflow flag. */
function readback(freePages: number, lastBias: number) {
  const mapped = new ArrayBuffer(16)
  new Uint32Array(mapped).set([PAGED_SHADOW_FEEDBACK_POOL, freePages >>> 0])
  new Float32Array(mapped, 8, 1)[0] = lastBias
  return mapped
}

test('a bias the feedback leaves where the last plan had it is no cause: a view held stays held', () => {
  const settles = settled(0),
    settle = settles.current
  assert.deepEqual(waits(settle), [false, false, false], 'held before the feedback lands')
  const cache = new PagedShadowCacheManager()
  landPoolFeedback(
    readback(cache.poolPages / 2, 0),
    0,
    cache,
    new PagedShadowOverflowLog(),
    settles,
  )
  assert.equal(cache.pressureBias, 0, 'half the pool free: the bias stays')
  assert.deepEqual(waits(settle), [false, false, false])
})

test("a bias the feedback moves past the last plan's is a cause until a plan reads it", () => {
  const settles = settled(0),
    settle = settles.current
  const cache = new PagedShadowCacheManager()
  // The pool full: the frame drawn at bias 0 was short of pages, and the bias rises.
  landPoolFeedback(readback(-8, 0), 0, cache, new PagedShadowOverflowLog(), settles)
  assert.ok(cache.pressureBias > 0, 'the bias moved')
  assert.deepEqual(waits(settle), [true, true, true], 'a view held is drawn again')
  // The plan that reads it notes it, and its count settles the maps again.
  const copy = {} as GPUBuffer
  notePagedShadowFrame(settle, 6, PLAN, 0, cache.pressureBias, true)
  stampPagedShadowStats(settle, copy, 6)
  settles.land(copy, 0, 12)
  assert.equal(pagedShadowUnsettled(settle, true), false, 'its count landed with no page drawn')
  assert.equal(pagedShadowArrived(settle, true), true)
  for (let frame = 7; frame <= 10; frame++)
    notePagedShadowFrame(settle, frame, PLAN, 0, cache.pressureBias, true)
  assert.deepEqual(waits(settle), [false, false, false], 'four frames after it without counters')
})
