// The clears count the pages the raster is to draw (`listClears`, `poolPagesWgsl.ts`): those of
// a map drawn uncached (`PAGED_SHADOW_META_VIEW_UNCACHED`) in a word of their own
// (`PAGED_SHADOW_COUNT_CLEARED_UNCACHED`), the maps' settle reading the other alone (`pagedShadowSettle.ts`), the
// pages drawn their sum (`enginePagedShadow.ts`). Red at the base: every page was counted in one word, so the
// pages a map that keeps nothing draws on every frame kept a still view's settle unsettled for ever.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslConstants } from '../../../materials/texture/shaderRule.fixture.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { pagedShadowPoolPageKernels } from './poolPagesWgsl.ts'
import { pagedShadowLayout } from '../../../lighting/shadows/pagedShadow/layout.ts'
import {
  PAGED_SHADOW_COUNT_CLEARED,
  PAGED_SHADOW_COUNT_CLEARED_UNCACHED,
  PAGED_SHADOW_STATS_WORDS,
} from '../../../lighting/shadows/pagedShadow/constants.ts'

const LAYOUT = pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 7 })
const LIST = pagedShadowPoolPageKernels(LAYOUT, { stats: true }).listClears.code
const K = wgslConstants(LIST)

/** The clears listed over a pool whose pages hold `flags`, a page each: the stats words counted and
 *  the layers listed (a static layer at its page plus the pool's pages). */
function cleared(flags: readonly number[]) {
  const stats = new Array<number>(PAGED_SHADOW_STATS_WORDS).fill(0),
    clearArgs = [16, 0, 1, 0],
    toClear: number[] = []
  const pages = flags.map((word) => ({ flags: word }))
  const list = shaderRun<{ pagedShadowListClears(id: number[]): void }>(
    LIST,
    ['pagedShadowListClears'],
    {
      ...K,
      pagedShadow: { poolPages: pages.length },
      pagedShadowPm: { fullClears: 0 },
      pagedShadowPoolPageInfo: pages,
      pagedShadowClearArgs: clearArgs,
      pagedShadowPagesToClearStore: (slot: number, page: number) => void (toClear[slot] = page),
      pagedShadowStats: stats,
    },
  )
  for (let k = 0; k <= pages.length; k++) list.pagedShadowListClears([k, 0, 0])
  return { stats, toClear, listed: clearArgs[1] }
}

test('the clears count the pages of a map drawn uncached apart from those of the maps drawn cached', () => {
  const [W, S, D, U] = [
    K.PAGED_SHADOW_PAGE_WANTED,
    K.PAGED_SHADOW_PAGE_STATIC_STALE,
    K.PAGED_SHADOW_PAGE_DYNAMIC_STALE,
    K.PAGED_SHADOW_META_VIEW_UNCACHED,
  ]
  const { stats, toClear, listed } = cleared([
    W | S | D, // a cached map's page drawn anew: its two layers
    W | S | D | U, // an uncached map's: its dynamic layer alone
    W | D | U, // an uncached map's
    W, // kept whole
    0, // no map holds it
  ])
  assert.deepEqual([listed, toClear], [4, [5, 0, 1, 2]], 'the layers listed as they always were')
  assert.equal(stats[PAGED_SHADOW_COUNT_CLEARED], 2, "the cached map's two layers")
  assert.equal(stats[PAGED_SHADOW_COUNT_CLEARED_UNCACHED], 2, 'a layer each of the uncached maps')
  assert.equal(
    stats.reduce((sum, word) => sum + word, 0),
    4,
    'no other word counted',
  )
})
