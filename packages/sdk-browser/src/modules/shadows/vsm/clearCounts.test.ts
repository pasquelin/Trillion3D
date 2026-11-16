// The clears count the pages the raster is to draw (`listClears`, `physicalPagesWgsl.ts`): those of
// a map drawn uncached (`VSM_META_VIEW_UNCACHED`) in a word of their own
// (`VSM_COUNT_CLEARED_UNCACHED`), the maps' settle reading the other alone (`vsmSettle.ts`), the
// pages drawn their sum (`engineVsm.ts`). Red at the base: every page was counted in one word, so the
// pages a map that keeps nothing draws on every frame kept a still view's settle unsettled for ever.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslConstants } from '../../../materials/texture/shaderRule.fixture.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { vsmPhysicalPageKernels } from './physicalPagesWgsl.ts'
import { vsmLayout } from '../../../lighting/shadows/vsm/layout.ts'
import {
  VSM_COUNT_CLEARED,
  VSM_COUNT_CLEARED_UNCACHED,
  VSM_STATS_WORDS,
} from '../../../lighting/shadows/vsm/constants.ts'

const LAYOUT = vsmLayout({ coverMode: 'suns', fullMapCapacity: 7 })
const LIST = vsmPhysicalPageKernels(LAYOUT, { stats: true }).listClears.code
const K = wgslConstants(LIST)

/** The clears listed over a pool whose pages hold `flags`, a page each: the stats words counted and
 *  the layers listed (a static layer at its page plus the pool's pages). */
function cleared(flags: readonly number[]) {
  const stats = new Array<number>(VSM_STATS_WORDS).fill(0),
    clearArgs = [16, 0, 1, 0],
    toClear: number[] = []
  const pages = flags.map((word) => ({ flags: word }))
  const list = shaderRun<{ vsmListClears(id: number[]): void }>(LIST, ['vsmListClears'], {
    ...K,
    vsm: { poolPages: pages.length },
    vsmPm: { fullClears: 0 },
    vsmPoolPageInfo: pages,
    vsmClearArgs: clearArgs,
    vsmPagesToClearStore: (slot: number, page: number) => void (toClear[slot] = page),
    vsmStats: stats,
  })
  for (let k = 0; k <= pages.length; k++) list.vsmListClears([k, 0, 0])
  return { stats, toClear, listed: clearArgs[1] }
}

test('the clears count the pages of a map drawn uncached apart from those of the maps drawn cached', () => {
  const [W, S, D, U] = [
    K.VSM_PAGE_WANTED,
    K.VSM_PAGE_STATIC_STALE,
    K.VSM_PAGE_DYNAMIC_STALE,
    K.VSM_META_VIEW_UNCACHED,
  ]
  const { stats, toClear, listed } = cleared([
    W | S | D, // a cached map's page drawn anew: its two layers
    W | S | D | U, // an uncached map's: its dynamic layer alone
    W | D | U, // an uncached map's
    W, // kept whole
    0, // no map holds it
  ])
  assert.deepEqual([listed, toClear], [4, [5, 0, 1, 2]], 'the layers listed as they always were')
  assert.equal(stats[VSM_COUNT_CLEARED], 2, "the cached map's two layers")
  assert.equal(stats[VSM_COUNT_CLEARED_UNCACHED], 2, 'a layer each of the uncached maps')
  assert.equal(
    stats.reduce((sum, word) => sum + word, 0),
    4,
    'no other word counted',
  )
})
