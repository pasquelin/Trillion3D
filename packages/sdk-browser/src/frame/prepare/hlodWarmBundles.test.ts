// What a warm-up asks of a page list (`firstBundles`): the pages of its first bundles in the order
// listed, a later page of a bundle already taken kept, none of a bundle past the first ones — the
// one rule of a warming actor (`hlodWarm.ts`) and of a held cell file's placement (`heldWarm.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { PREFETCH_BUNDLES, firstBundles } from './hlodWarmBundles.ts'

test('the pages of the first bundles listed are asked, a later page of one of them too, none past them', () => {
  // Page 2k lies in bundle k; page 2k + 1 in bundle 0, listed after every other.
  const ranks = Array.from({ length: PREFETCH_BUNDLES + 2 }, (_, k) => 2 * k)
  ranks.push(1, 3)
  const bundleOf = (rank: number) => (rank % 2 ? 0 : rank / 2)
  const { ranks: kept, bundles } = firstBundles(ranks, bundleOf)
  assert.deepEqual(
    kept,
    [...ranks.slice(0, PREFETCH_BUNDLES), 1, 3],
    'the first bundles, then the later pages of bundle 0',
  )
  assert.equal(new Set(kept.map(bundleOf)).size, PREFETCH_BUNDLES)
  assert.equal(bundles, PREFETCH_BUNDLES, 'the bundles they lie in, counted')
})
