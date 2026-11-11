import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../contracts/settingRules.ts'
import { SURFACE_CACHE_RULES } from '../../contracts/surfaceCacheOptions.ts'
import { recaptureOwed, refreshOwed } from './captures.ts'
import { createSurfaceCache, type SurfaceCache } from './state.ts'
import { createKeyedHeap } from './keyedHeap.ts'
import { invalidatePlacement } from './placements.ts'
import { MIN_RES_LEVEL } from './cardResolution.ts'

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

test('a page asked to be captured again is owed while an image can capture it, and no longer', () => {
  const cacheOf = (options: object) => {
    const cache = createSurfaceCache(resolveSettings(SURFACE_CACHE_RULES, options))
    cache.recapture.add(5, 0)
    return cache
  }
  assert.equal(recaptureOwed(cacheOf({})), true)
  assert.equal(
    recaptureOwed(createSurfaceCache(resolveSettings(SURFACE_CACHE_RULES, {}))),
    false,
    'none asked',
  )
  assert.equal(recaptureOwed(cacheOf({ surfaceCacheCardCapturesPerFrame: 0 })), false)
  assert.equal(recaptureOwed(cacheOf({ surfaceCacheFreeze: true })), false)
  assert.equal(recaptureOwed(cacheOf({ surfaceCacheFreezeUpdateFrame: 1 })), false)
  assert.equal(
    recaptureOwed(cacheOf({ surfaceCacheCardCaptureEnableInvalidation: false })),
    true,
    'what a page read landed is owed whatever the invalidation setting',
  )
})

test('the invalidation setting gates what a change of a mesh asks, and nothing else', () => {
  const changed = (options: object) => {
    const cache = {
      settings: resolveSettings(SURFACE_CACHE_RULES, options),
      placements: new Map([[4, { meshCards: 0 }]]),
      meshCards: { at: () => ({ firstCard: 0, numCards: 1 }) },
      cards: {
        at: () => ({
          minResLevel: MIN_RES_LEVEL,
          maxResLevel: MIN_RES_LEVEL,
          mips: [{ spanOffset: 6, spanSize: 1 }],
        }),
      },
      pages: { at: () => ({ physX: 0, physY: 0 }) },
      recapture: createKeyedHeap(),
      frame: 2,
    } as unknown as SurfaceCache
    invalidatePlacement(cache, 4)
    return cache.recapture.size
  }
  assert.equal(changed({}), 1, 'a mesh changed: its page is asked again')
  assert.equal(
    changed({ surfaceCacheCardCaptureEnableInvalidation: false }),
    0,
    'turned off: it asks nothing',
  )
})
