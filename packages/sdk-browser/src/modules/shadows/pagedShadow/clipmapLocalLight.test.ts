// The local lights' moving bias, mobility and mip mode, as the clipmap's siblings build them.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PAGED_SHADOW_MAP_COARSE,
  PAGED_SHADOW_MAP_COARSE_KEEPS_DYNAMIC,
  pagedShadowLocalMipLevel,
} from '../../../lighting/shadows/pagedShadow/constants.ts'
import { PagedShadowCacheManager } from './cacheManager.ts'
import { PagedShadowMapIds } from './mapIds.ts'
import {
  addPagedShadowLocalLightShadow,
  pagedShadowLocalViewData,
  type PagedShadowLocalLightInput,
} from './localLight.ts'
import { PROJECTION, VIEW, mapsOf } from './clipmap.fixture.ts'

test("a local light reads the moving bias as the sun does, and marks its last mip's page by the mode", () => {
  const camera = { view: VIEW, projection: PROJECTION, perspective: true, eye: [0, 0, 0] }
  const views = [pagedShadowLocalViewData(camera, { width: 1024, height: 768 })]
  const spot = {
    ...{ id: 'spot', kind: 'spot' as const, position: [0, 3, -20], direction: [0, -1, 0] },
    ...{ range: 6, outerCone: 0.601, movable: true },
  }
  const cache = new PagedShadowCacheManager()
  const mip = (frameNumber: number, changes = {}) =>
    addPagedShadowLocalLightShadow(cache, spot, views, mapsOf(changes, frameNumber)).finestMip
  const moving = { shadowResolutionLodBiasLocal: 0, shadowResolutionLodBiasLocalMoving: 3 }
  const [made, half, rest] = [mip(0, moving), mip(5, moving), mip(10, moving)]
  assert.ok(
    made > rest && made >= half && half >= rest,
    `${made}, ${half}, ${rest}: coarser while it moves`,
  )
  assert.equal(
    rest,
    mip(11, { shadowResolutionLodBiasLocal: 0, shadowResolutionLodBiasLocalMoving: 0 }),
    'at rest: its own bias',
  )
  const flags = (mode: 0 | 1 | 2) =>
    addPagedShadowLocalLightShadow(
      new PagedShadowCacheManager(),
      spot,
      views,
      mapsOf({ shadowMarkCoarsePagesLocal: mode, shadowDistantLightMode: 0 }),
    ).cacheEntry.mapCaches[0].projectionData.flags
  assert.deepEqual(
    [0, 1, 2].map((mode) => [
      !!(flags(mode as 0) & PAGED_SHADOW_MAP_COARSE),
      !!(flags(mode as 0) & PAGED_SHADOW_MAP_COARSE_KEEPS_DYNAMIC),
    ]),
    [
      [false, false],
      [true, false],
      [true, true],
    ],
  )
})

/** A movable spot of the view of `PROJECTION`, a cache of lights, and the settings that bias its maps by 3
 *  levels while it moves. */
function movableSpot() {
  const camera = { view: VIEW, projection: PROJECTION, perspective: true, eye: [0, 0, 0] }
  const spot = {
    ...{ id: 'spot', kind: 'spot' as const, position: [0, 3, -20], direction: [0, -1, 0] },
    ...{ range: 6, outerCone: 0.601, movable: true },
  }
  return {
    views: [pagedShadowLocalViewData(camera, { width: 1024, height: 768 })],
    spot,
    cache: new PagedShadowCacheManager(),
    moving: { shadowResolutionLodBiasLocal: 0, shadowResolutionLodBiasLocalMoving: 3 },
  }
}

test('a movable local light is moving when its pose or its shape changes: cones, range, source', () => {
  const { views, spot, cache, moving } = movableSpot()
  const biasAt = (frameNumber: number, light: PagedShadowLocalLightInput) =>
    addPagedShadowLocalLightShadow(cache, light, views, mapsOf(moving, frameNumber)).cacheEntry
      .mapCaches[0].projectionData.levelBias
  assert.equal(biasAt(0, spot), 3, 'made: moving')
  assert.equal(biasAt(20, spot), 0, 'at rest')
  assert.equal(biasAt(21, { ...spot, range: 8 }), 3, 'a new range moves it')
  assert.equal(biasAt(41, { ...spot, range: 8 }), 0, 'at rest again')
  assert.equal(biasAt(42, { ...spot, range: 8, outerCone: 0.9 }), 3, 'a new cone too')
  assert.equal(biasAt(62, { ...spot, range: 8, outerCone: 0.9 }), 0, 'at rest again')
  let shaped: PagedShadowLocalLightInput = {
    ...spot,
    range: 8,
    outerCone: 0.9,
    position: [1, 3, -20],
  }
  assert.equal(biasAt(63, shaped), 3)
  // The inner cone, the source's radius, soft radius and length: the light is remade on each.
  let frameNumber = 63
  for (const change of [
    { innerCone: 0.3 },
    { sourceRadius: 0.2 },
    { softSourceRadius: 0.1 },
    { sourceLength: 0.5 },
  ]) {
    assert.equal(biasAt(frameNumber + 20, shaped), 0, 'at rest')
    frameNumber += 21
    shaped = { ...shaped, ...change }
    assert.equal(biasAt(frameNumber, shaped), 3, `${Object.keys(change)} moves it`)
  }
})

test('a movable light keeps its mobility when its cache entry is made again, and loses it with the light', () => {
  const { views, spot, cache, moving } = movableSpot()
  const biasAt = (frameNumber: number) =>
    addPagedShadowLocalLightShadow(cache, spot, views, mapsOf(moving, frameNumber)).cacheEntry
      .mapCaches[0].projectionData.levelBias
  assert.equal(biasAt(0), 3, 'made: moving')
  assert.equal(biasAt(20), 0, 'at rest')
  // Out of view long enough for its entry to go — a kept plan that claims none —, then back: the
  // light has not moved.
  cache.commitIds(new PagedShadowMapIds())
  assert.equal(biasAt(21), 0, 'at rest still')
  // Gone from the scene, then added: a new light.
  cache.dropRemovedLights((id) => id === 'spot')
  assert.equal(biasAt(22), 3, 'moving again')
})

test('a local light’s finest mip takes the mip mode: all, the even ones, the odd ones', () => {
  // Footprints of 4.5, 9 and 200 texels: floors of log2 of 2, 3 and 7.
  const mips = (mode: number) =>
    [4.5, 9, 200].map((footprint) => pagedShadowLocalMipLevel(footprint, 0, 0, 0, mode))
  assert.deepEqual(mips(0), [2, 3, 7])
  assert.deepEqual(mips(1), [2, 2, 6])
  assert.deepEqual(mips(2), [3, 3, 7])
})
