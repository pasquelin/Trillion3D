import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../contracts/settingRules.ts'
import { SURFACE_ATLAS_RULES } from '../../contracts/surfaceAtlasOptions.ts'
import { recaptureOwed, refreshOwed } from './captures.ts'
import { createSurfaceAtlas, type SurfaceAtlas } from './state.ts'
import { createKeyedHeap } from './keyedHeap.ts'
import { invalidatePlacement } from './placements.ts'
import { MIN_IMPRINT_LEVEL } from './imprintResolution.ts'

/** A cache of one captured page, at update frame 5, under `options`. */
function onePage(options: object, pending = false) {
  const cache = createSurfaceAtlas(resolveSettings(SURFACE_ATLAS_RULES, options))
  cache.captured.add(5, 0)
  cache.pages.at = () => ({ pending }) as never
  return cache
}

test('the refresh owes a page captured no later than what changed, never one since', () => {
  assert.equal(refreshOwed(onePage({}), 5), true)
  assert.equal(refreshOwed(onePage({}), 4), false)
  assert.equal(
    refreshOwed(createSurfaceAtlas(resolveSettings(SURFACE_ATLAS_RULES, {})), 5),
    false,
    'no page',
  )
})

test('it owes nothing it could never pay', () => {
  assert.equal(refreshOwed(onePage({ surfaceAtlasImprintCaptureRefreshFraction: 0 }), 5), false)
  assert.equal(refreshOwed(onePage({ surfaceAtlasImprintCapturesPerFrame: 0 }), 5), false)
  assert.equal(refreshOwed(onePage({ surfaceAtlasFreeze: true }), 5), false)
  assert.equal(refreshOwed(onePage({ surfaceAtlasFreezeUpdateFrame: 1 }), 5), false)
  assert.equal(refreshOwed(onePage({}, true), 5), false, 'a page on its way back stops the refresh')
})

test('a page asked to be captured again is owed while an image can capture it, and no longer', () => {
  const cacheOf = (options: object) => {
    const cache = createSurfaceAtlas(resolveSettings(SURFACE_ATLAS_RULES, options))
    cache.recapture.add(5, 0)
    return cache
  }
  assert.equal(recaptureOwed(cacheOf({})), true)
  assert.equal(
    recaptureOwed(createSurfaceAtlas(resolveSettings(SURFACE_ATLAS_RULES, {}))),
    false,
    'none asked',
  )
  assert.equal(recaptureOwed(cacheOf({ surfaceAtlasImprintCapturesPerFrame: 0 })), false)
  assert.equal(recaptureOwed(cacheOf({ surfaceAtlasFreeze: true })), false)
  assert.equal(recaptureOwed(cacheOf({ surfaceAtlasFreezeUpdateFrame: 1 })), false)
  assert.equal(
    recaptureOwed(cacheOf({ surfaceAtlasImprintCaptureEnableInvalidation: false })),
    true,
    'what a page read landed is owed whatever the invalidation setting',
  )
})

test('the invalidation setting gates what a change of a mesh asks, and nothing else', () => {
  const changed = (options: object) => {
    const cache = {
      settings: resolveSettings(SURFACE_ATLAS_RULES, options),
      placements: new Map([[4, { meshImprints: 0 }]]),
      meshImprints: { at: () => ({ firstImprint: 0, numImprints: 1 }) },
      imprints: {
        at: () => ({
          minResLevel: MIN_IMPRINT_LEVEL,
          maxResLevel: MIN_IMPRINT_LEVEL,
          mips: [{ spanOffset: 6, spanSize: 1 }],
        }),
      },
      pages: { at: () => ({ physX: 0, physY: 0 }) },
      recapture: createKeyedHeap(),
      frame: 2,
    } as unknown as SurfaceAtlas
    invalidatePlacement(cache, 4)
    return cache.recapture.size
  }
  assert.equal(changed({}), 1, 'a mesh changed: its page is asked again')
  assert.equal(
    changed({ surfaceAtlasImprintCaptureEnableInvalidation: false }),
    0,
    'turned off: it asks nothing',
  )
})
