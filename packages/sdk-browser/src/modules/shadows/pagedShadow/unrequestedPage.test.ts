// A page held but not asked this frame keeps the fine flag it was drawn with, so the invalidation
// finds it: a caster that moves while nobody asks the page is not missed when the page is asked
// again at the same detail and served from the cache. The keep rule (`pagedShadowKeepPages`) run over a made-up pool.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { wgslConstants } from '../../../materials/texture/shaderRule.fixture.ts'
import { pagedShadowLayout } from '../../../lighting/shadows/pagedShadow/layout.ts'
import { pagedShadowPoolPageKernels } from './poolPagesWgsl.ts'

const { code } = pagedShadowPoolPageKernels(
  pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 127, sunMapCapacity: 35 }),
  { stats: false },
).keepPages
const K = wgslConstants(code)

/** The rule run on a pool of one page whose words are `flags` and whose last request was `age` frames ago, nobody asking it now:
 *  what it stores in the page's marks, the words it is left with, and the page lists it leaves: the
 *  LRU list's entry (the page, or `K.PM_NONE` once it left) and the empty list's pages. */
function keptUnrequested(flags: number, age: number) {
  const marks: number[] = []
  // The page lists of a pool of one page: four lists of one entry and a count; last frame's
  // requested list holds page 0, whole (its count is the pool's).
  const lists = new Array<number>(8).fill(0)
  const previous = new Array<number>(8).fill(0)
  previous[K.PM_LIST_REQUESTED! * 2 + 1] = 1
  const pool = [{ flags, mapId: 1, pageAddress: [0, 0], mipLevel: 0, lastWantedStamp: 100 - age }]
  shaderRun<{ pagedShadowKeepPages: (index: { x: number }) => void }>(
    code,
    ['pagedShadowKeepPages'],
    {
      pagedShadow: { poolPages: 1, frameStamp: 100, pageKeepFrames: 10, deferredBudget: 0 },
      pagedShadowPm: { hasPrevFrame: 1, lruAllocation: 1, skipDynamicInvalidation: 0 },
      pagedShadowFreePages: lists,
      pagedShadowPrevFreePages: previous,
      pagedShadowPoolPageInfo: pool,
      pagedShadowHandleFromId: () => ({ id: 1 }),
      pagedShadowTableEntryOf: () => ({ tableXY: [0, 0] }),
      pagedShadowTableIndex: () => 0,
      pagedShadowPageMarkIndex: () => 0,
      pagedShadowPageRequestsLoad: () => 0,
      pagedShadowProjectionOf: () => ({ lightUnseen: false }),
      pagedShadowPageMarksStore: (_at: number, value: number) => void marks.push(value),
      pagedShadowPageTableStore: () => {},
      pagedShadowPackTableEntry: () => 0,
      pagedShadowPoolPageOf: () => 0,
      pagedShadowCount: () => {},
    },
  ).pagedShadowKeepPages({ x: 0 })
  const emptyAt = K.PM_LIST_EMPTY * 2,
    emptyCount = lists[emptyAt + 1]
  return {
    marks,
    flags: pool[0].flags,
    lru: lists[K.PM_LIST_LRU * 2],
    emptyCount,
    empty: lists.slice(emptyAt, emptyAt + emptyCount),
  }
}

test('an unrequested page held within its age is stored wanted and fine as it was drawn, its words kept and marked unseen', () => {
  const drawn = K.PAGED_SHADOW_PAGE_FINE | K.PAGED_SHADOW_META_STATIC_STALE
  const kept = keptUnrequested(drawn, 3)
  assert.deepEqual(kept.marks, [K.PAGED_SHADOW_PAGE_WANTED | K.PAGED_SHADOW_PAGE_FINE])
  assert.equal(
    kept.flags,
    (drawn | K.PAGED_SHADOW_META_UNSEEN) >>> 0,
    'its words, stale bits included',
  )
  assert.equal(kept.lru, 0, 'it keeps its place in the LRU list')
  assert.equal(kept.emptyCount, 0)
})

test('an unrequested page drawn coarse is stored wanted alone: no fine flag is made up', () => {
  const kept = keptUnrequested(K.PAGED_SHADOW_META_DYNAMIC_STALE, 3)
  assert.deepEqual(kept.marks, [K.PAGED_SHADOW_PAGE_WANTED])
})

test('a page unrequested for longer than the pool keeps pages is emptied: no mark is stored for it', () => {
  const kept = keptUnrequested(K.PAGED_SHADOW_PAGE_FINE, 11)
  assert.deepEqual(kept.marks, [])
  assert.equal(kept.flags, 0)
  assert.equal(kept.lru, K.PM_NONE, 'it left the LRU list')
  assert.deepEqual(kept.empty, [0], 'for the empty list')
})
