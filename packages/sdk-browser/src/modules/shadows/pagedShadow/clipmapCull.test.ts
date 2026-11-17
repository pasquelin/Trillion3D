// The sun's and the local lights' offset thresholds, depth cull ranges and receiver cover.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PAGED_SHADOW_MAP_COVERAGE,
  PAGED_SHADOW_MAP_UNCACHED,
  PAGED_SHADOW_NEXT_KEEPS_PAGES,
} from '../../../lighting/shadows/pagedShadow/constants.ts'
import { type PagedShadowClipmap } from './clipmap.ts'
import { PagedShadowCacheManager } from './cacheManager.ts'
import { pagedShadowCacheKey } from './lightCache.ts'
import { addPagedShadowLocalLightShadow, pagedShadowLocalViewData } from './localLight.ts'
import {
  PROJECTION,
  VIEW,
  clipDepth,
  cullingEnd,
  firstPersonFrames,
  frame,
  mapsOf,
  renderedFrames,
} from './clipmap.fixture.ts'
import { FLOAT32_MAX } from '../../../../../math/src/constants.ts'

// An object that names a distance past which its offset stops is moved in the levels whose threshold
// (`wpoThreshold`, the square of the distance in map units) it does not pass: it grows four times for a
// level, the bias holds it back by whole levels, and the setting off leaves no threshold.
test('each level of the sun’s clipmap says the distance past which it shows no motion, the setting and its bias moving it', () => {
  const thresholds = (changes: Parameters<typeof mapsOf>[0] = {}) =>
    frame(new PagedShadowCacheManager(), [0, 0, 0], 1024, mapsOf(changes)).cacheEntry.mapCaches.map(
      (map) => map.projectionData.wpoThreshold,
    )
  const held = thresholds()
  assert.ok(held.every((value) => value > 0))
  for (let level = 1; level < held.length; level++)
    assert.equal(held[level] / held[level - 1], 4, `level ${level}: twice the distance, squared`)
  const lowered = thresholds({ shadowClipmapWpoDisableDistanceLodBias: 0 })
  assert.equal(
    lowered[0] / held[0],
    2 ** 6,
    'the bias of 3 holds it back by three levels (a distance 8×)',
  )
  assert.ok(thresholds({ shadowClipmapWpoDisableDistance: false }).every((value) => value === 0))
})

// The threshold counts the clipmap's whole resolution bias: the sun's at rest, -1.5, plus the screen's
// term, log2 of the level-0 texels a pixel spans (8192 over the width, for this 90° view).
test('a level’s offset threshold is two to twice its level less the bias and the clipmap’s resolution bias, which follows the view’s width', () => {
  const thresholds = (width: number) => {
    const clipmap = frame(new PagedShadowCacheManager(), [0, 0, 0], width)
    const bias = -1.5 + Math.log2(8192 / width)
    assert.ok(Math.abs(clipmap.levelBias - bias) < 1e-5, `width ${width}: the bias is ${bias}`)
    return clipmap.cacheEntry.mapCaches.map(({ projectionData }, i) => {
      const level = clipmap.firstLevel + i,
        expected = 2 ** (2 * Math.ceil(level - 3 - bias)) / 1e4
      assert.ok(Math.abs(projectionData.wpoThreshold / expected - 1) < 1e-6, `level ${level}`)
      return projectionData.wpoThreshold
    })
  }
  const narrow = thresholds(1024),
    wide = thresholds(2048)
  assert.equal(wide[0] / narrow[0], 4, 'a view twice as wide: the level shifts by one')
})

test('a shift of the offset threshold redraws a cached level only where the setting asks it', () => {
  const kept = (invalidates: boolean, width: number) => {
    const cache = new PagedShadowCacheManager(),
      maps = mapsOf({ shadowClipmapWpoDisableDistanceInvalidateOnScaleChange: invalidates })
    for (let n = 0; n < 2; n++) {
      cache.frameStamp = n
      frame(cache, [0, 0, 0], 1024, maps).cacheEntry.markRendered(n)
    }
    cache.frameStamp = 2
    return frame(cache, [0, 0, 0], width, maps).cacheEntry.mapCaches[0].nextMaps.flags
  }
  assert.equal(kept(false, 2048), PAGED_SHADOW_NEXT_KEEPS_PAGES, 'off: kept')
  assert.equal(kept(true, 2048), 0, 'on: the threshold shifted, drawn again')
  assert.equal(kept(true, 1024), PAGED_SHADOW_NEXT_KEEPS_PAGES, 'on, the threshold the same: kept')
})

test('a level’s dynamic cull range ends where its radius, less the resolution bias, ends', () => {
  const clipmap = frame(new PagedShadowCacheManager(), [0, 0, 0])
  // Level 6 at width 1024: the bias is 1.5, so the level shows 2^(6 + 1 - 1.5) cm along the light,
  // a single-precision radius.
  const end = cullingEnd(6),
    depthRadius = 128e3
  const near = clipmap.cacheEntry.mapCaches[0].projectionData.dynamicDepthCullRange
  assert.ok(Math.abs(near[0] - clipDepth(clipmap.levels[0], end)) < 1e-12)
  assert.ok(Math.abs(near[0] - (1 - (end + depthRadius) * (0.5 / depthRadius))) < 1e-12)
  assert.equal(near[1], FLOAT32_MAX)
  assert.equal(clipmap.levels[0].viewToClip[14], 0.5, 'the matrix is the cached one')
  const off = frame(
    new PagedShadowCacheManager(),
    [0, 0, 0],
    1024,
    mapsOf({ shadowClipmapCullDynamicTightly: false }),
  )
  assert.deepEqual(off.cacheEntry.mapCaches[0].projectionData.dynamicDepthCullRange, [
    0,
    FLOAT32_MAX,
  ])
  assert.deepEqual(off.levels[0].viewToClip, clipmap.levels[0].viewToClip, 'the same matrix')
})

test('a clipmap that keeps no page cuts its depth range from the near side of the level to the end of what it shows', () => {
  const clipmap = renderedFrames(
    new PagedShadowCacheManager(),
    3,
    mapsOf({ shadowForceInvalidateDirectional: true }),
  )
  const depthRadius = 128e3
  const level = clipmap.levels[0]
  assert.ok(Math.abs(clipDepth(level, -depthRadius) - 1) < 1e-9, 'the near side: depthRadius')
  assert.ok(Math.abs(clipDepth(level, cullingEnd(6))) < 1e-9, 'the far side: cullingEnd')
  const record = clipmap.cacheEntry.mapCaches[0].projectionData
  assert.deepEqual(record.dynamicDepthCullRange, [0, FLOAT32_MAX], 'the range is the matrix’s own')
  assert.ok(clipmap.cacheEntry.isUncached && record.flags & PAGED_SHADOW_MAP_UNCACHED, 'uncached')
  assert.ok(
    !renderedFrames(new PagedShadowCacheManager(), 3).cacheEntry.isUncached,
    'otherwise cached',
  )
  const loose = renderedFrames(
    new PagedShadowCacheManager(),
    3,
    mapsOf({ shadowForceInvalidateDirectional: true, shadowClipmapCullDynamicTightly: false }),
  )
  assert.equal(loose.levels[0].viewToClip[14], 0.5, 'not tight: the cached level’s matrix')
  assert.ok(loose.cacheEntry.isUncached, 'still uncached')
})

test('a first-person clipmap keeps no page and cuts its depth range tightly, beside the sun’s own entry', () => {
  const cache = new PagedShadowCacheManager()
  const regular = renderedFrames(cache, 3)
  const own = firstPersonFrames(cache, 3)
  assert.notEqual(own.cacheEntry, regular.cacheEntry)
  assert.equal(cache.entries.get(pagedShadowCacheKey('sun', '', 1)), own.cacheEntry)
  assert.equal(cache.entries.get(pagedShadowCacheKey('sun', '')), regular.cacheEntry)
  assert.ok(own.cacheEntry.isUncached && !regular.cacheEntry.isUncached)
  // Its first level is 8: radius 2^9 cm, shown to 2^(8 + 1 - 1.5) cm.
  const level = own.levels[0],
    depthRadius = 2 ** 9 * 1000
  assert.ok(Math.abs(clipDepth(level, -depthRadius) - 1) < 1e-9)
  assert.ok(Math.abs(clipDepth(level, 2 ** (8 + 1 - 1.5))) < 1e-9)
})

test('a sun’s clipmap draws for the receivers’ cover unless the setting turns it off, which draws its pages again and cuts no depth range', () => {
  const covered = (clipmap: PagedShadowClipmap) =>
    clipmap.cacheEntry.mapCaches.map(
      (map) => !!(map.projectionData.flags & PAGED_SHADOW_MAP_COVERAGE),
    )
  const on = renderedFrames(new PagedShadowCacheManager(), 3)
  assert.ok(on.cacheEntry.useCover && covered(on).every(Boolean), 'by default')
  const near = on.cacheEntry.mapCaches[0].projectionData.dynamicDepthCullRange[0]
  assert.notEqual(near, 0, 'and its moving casters are culled past the level')
  const cache = new PagedShadowCacheManager()
  renderedFrames(cache, 3)
  const off = mapsOf({ shadowUseReceiverMaskDirectional: false })
  const turned = frame(cache, [0, 0, 0], 1024, off)
  assert.ok(turned.cacheEntry.isUncached, 'turned off: the cached pages are drawn again')
  assert.ok(!turned.cacheEntry.useCover && !covered(turned).some(Boolean))
  assert.deepEqual(turned.cacheEntry.mapCaches[0].projectionData.dynamicDepthCullRange, [
    0,
    FLOAT32_MAX,
  ])
  const tight = renderedFrames(
    new PagedShadowCacheManager(),
    3,
    mapsOf({ shadowUseReceiverMaskDirectional: false, shadowForceInvalidateDirectional: true }),
  )
  assert.ok(
    Math.abs(clipDepth(tight.levels[0], cullingEnd(6))) < 1e-9,
    'nothing cached: still tight',
  )
})

const localCamera = { view: VIEW, projection: PROJECTION, perspective: true, eye: [0, 0, 0] }
const localViews = [pagedShadowLocalViewData(localCamera, { width: 1024, height: 768 })]
const localSpot = {
  ...{ id: 'spot', kind: 'spot' as const, position: [0, 3, -20], direction: [0, -1, 0] },
  ...{ range: 6, outerCone: 0.601 },
}

test('a local light draws for the receivers’ cover only where the setting asks it, and is drawn again when that changes', () => {
  const cache = new PagedShadowCacheManager()
  const covers = (changes: Parameters<typeof mapsOf>[0]) => {
    const entry = addPagedShadowLocalLightShadow(
      cache,
      localSpot,
      localViews,
      mapsOf(changes),
    ).cacheEntry
    entry.markRendered(cache.frameStamp)
    return [entry.useCover, !!(entry.mapCaches[0].projectionData.flags & PAGED_SHADOW_MAP_COVERAGE)]
  }
  assert.deepEqual(covers({}), [false, false], 'by default: none')
  for (cache.frameStamp = 1; cache.frameStamp < 3; cache.frameStamp++) covers({})
  const entry = cache.entries.get(pagedShadowCacheKey('spot'))!
  assert.ok(!entry.isInvalidated(), 'drawn')
  assert.deepEqual(covers({ shadowUseReceiverMaskLocal: true }), [true, true])
  assert.ok(!entry.isInvalidated(), 'drawn')
  cache.frameStamp = 4
  const off = mapsOf({ shadowUseReceiverMaskLocal: false })
  addPagedShadowLocalLightShadow(cache, localSpot, localViews, off)
  assert.ok(entry.isInvalidated() && !entry.useCover, 'turned off again: drawn again')
})

test('shadowForceInvalidateLocal draws the lights uncached each frame: none, those that are not distant, all of them', () => {
  const uncached = (mode: number, distantMode: number) => {
    const cache = new PagedShadowCacheManager()
    const changes = { shadowForceInvalidateLocal: mode, shadowDistantLightMode: distantMode }
    let entry!: ReturnType<typeof addPagedShadowLocalLightShadow>['cacheEntry']
    // The light stands still: each frame is asked at its own scene frame, none of them its move.
    for (cache.frameStamp = 0; cache.frameStamp < 4; cache.frameStamp++) {
      const maps = mapsOf(changes, cache.frameStamp)
      entry = addPagedShadowLocalLightShadow(cache, localSpot, localViews, maps).cacheEntry
      entry.markRendered(cache.frameStamp)
    }
    return entry.isUncached
  }
  // A light that is not distant (mode 0 of the distant lights), then one that is (mode 2: all).
  assert.deepEqual(
    [0, 1, 2].map((mode) => uncached(mode, 0)),
    [false, true, true],
  )
  assert.deepEqual(
    [0, 1, 2].map((mode) => uncached(mode, 2)),
    [false, false, true],
  )
})
