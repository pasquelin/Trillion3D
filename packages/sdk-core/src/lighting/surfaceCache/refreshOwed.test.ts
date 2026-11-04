import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../contracts/settingRules.ts'
import { SURFACE_CACHE_RULES } from '../../contracts/surfaceCacheOptions.ts'
import { refreshOwed } from './captures.ts'
import { createSurfaceCache } from './state.ts'

/** A cache of one captured page, at update frame 5, under `options`. */
function onePage(options: object, pending = false) {
  const cache = createSurfaceCache(resolveSettings(SURFACE_CACHE_RULES, options))
  cache.captured.add(5, 0)
  cache.pages.at = () => ({ pending }) as never
  return cache
}

test('the refresh owes a page captured no later than what changed, never one since', () => {
  assert.equal(refreshOwed(onePage({}), 5), true)
  assert.equal(refreshOwed(onePage({}), 4), false)
  assert.equal(
    refreshOwed(createSurfaceCache(resolveSettings(SURFACE_CACHE_RULES, {})), 5),
    false,
    'no page',
  )
})

test('it owes nothing it could never pay', () => {
  assert.equal(refreshOwed(onePage({ surfaceCacheCardCaptureRefreshFraction: 0 }), 5), false)
  assert.equal(refreshOwed(onePage({ surfaceCacheCardCapturesPerFrame: 0 }), 5), false)
  assert.equal(refreshOwed(onePage({ surfaceCacheFreeze: true }), 5), false)
  assert.equal(refreshOwed(onePage({ surfaceCacheFreezeUpdateFrame: 1 }), 5), false)
  assert.equal(refreshOwed(onePage({}, true), 5), false, 'a page on its way back stops the refresh')
})
