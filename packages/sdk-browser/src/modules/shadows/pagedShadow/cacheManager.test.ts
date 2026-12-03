// The CPU side of the shadow cache: its values and when it holds data.
// The cache's bias, ageing and placements over frames are in `cacheAging.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PAGED_SHADOW_PRESSURE_CALM_FRAMES,
  PAGED_SHADOW_POOL_PAGES,
  PAGED_SHADOW_PRESSURE_RISE,
  PAGED_SHADOW_PRESSURE_FALL,
} from '../../../lighting/shadows/pagedShadow/constants.ts'
import { PagedShadowCacheManager } from './cacheManager.ts'
import { PAGED_SHADOW_DEFAULT_SHADOWS } from '../../../lighting/shadows/pagedShadow/mapSettings.ts'

test('the cache and budget values', () => {
  const s = PAGED_SHADOW_DEFAULT_SHADOWS
  assert.deepEqual(
    [
      s.shadowCacheFramesStaticThreshold,
      s.shadowCacheMaxPageAgeSinceLastRequest,
      s.shadowCacheMaxLightAgeSinceLastRequest,
    ],
    [100, 1000, 10],
  )
  assert.equal(PAGED_SHADOW_POOL_PAGES, 4096)
  assert.deepEqual(
    [
      s.shadowDynamicResolutionMaxPagePoolLoadFactor,
      s.shadowDynamicResolutionMaxResolutionLodBias,
      PAGED_SHADOW_PRESSURE_RISE,
      PAGED_SHADOW_PRESSURE_FALL,
      PAGED_SHADOW_PRESSURE_CALM_FRAMES,
    ],
    [0.85, 2, 0.5, Math.fround(0.1), 10],
  )
})

test('the cache has data once a frame is extracted, until it is invalidated', () => {
  const cache = new PagedShadowCacheManager()
  assert.equal(cache.hasPreviousFrame(), false)
  cache.keepFrameForNext({
    mapCount: 1,
    sunBase: 0,
  })
  assert.equal(cache.hasPreviousFrame(), true)
  cache.invalidate()
  assert.equal(cache.hasPreviousFrame(), false, 'a pool resize drops the previous frame')
})
