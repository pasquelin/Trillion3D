// The sun's clipmap as the clipmap builds it: levels
// 6 to 22, level L of radius 2^(L+1) cm, each centre snapped to its own radius in light space, and
// a level's cached pages kept while the camera's depth along the light stays within 0.9 of its
// depth range (a Z range scale of 1000 radii).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PAGED_SHADOW_MAP_COARSE,
  PAGED_SHADOW_MAP_COARSE_KEEPS_DYNAMIC,
  PAGED_SHADOW_SUN_DEPTH_KEEP,
} from '../../../lighting/shadows/pagedShadow/constants.ts'
import {
  pagedShadowViewSuns,
  type PagedShadowClipmap,
  type PagedShadowDirectionalLightInput,
  type PagedShadowViewport,
} from './clipmap.ts'
import { PagedShadowCacheManager } from './cacheManager.ts'
import { addPagedShadowLocalLightShadow, pagedShadowLocalViewData } from './localLight.ts'
import {
  PAGED_SHADOW_DEFAULT_MAPS,
  PAGED_SHADOW_DEFAULT_SHADOWS,
} from '../../../lighting/shadows/pagedShadow/mapSettings.ts'
import { SUN, PROJECTION, VIEW, frame, lightSpace, mapsOf } from './clipmap.fixture.ts'

test('the levels: 6 to 22, a radius of 2^(L+1) cm, a depth range of 1000 radii', () => {
  const clipmap = frame(new PagedShadowCacheManager(), [0, 0, 0])
  assert.deepEqual([clipmap.firstLevel, clipmap.levels.length], [6, 17])
  const depthRadius = ({ clipmap }: { clipmap: { depthRadius: number } }) => clipmap.depthRadius
  assert.deepEqual(clipmap.cacheEntry.mapCaches.slice(0, 2).map(depthRadius), [128e3, 256e3])
  assert.equal(PAGED_SHADOW_SUN_DEPTH_KEEP, 0.9)
})

test('the shipped levels: 3 to 22, the first a radius of 16 cm, every level snapped to its own radius', () => {
  // A millimetre part's shadow near the eye stays sharp: texels of 32 cm / 16384 at the first level.
  const eye = [0.037, 0.012, -0.084]
  const clipmap = frame(new PagedShadowCacheManager(), eye, 1024, PAGED_SHADOW_DEFAULT_MAPS)
  assert.deepEqual([clipmap.firstLevel, clipmap.levels.length], [3, 20])
  const depthRadius = ({ clipmap }: { clipmap: { depthRadius: number } }) => clipmap.depthRadius
  assert.deepEqual(clipmap.cacheEntry.mapCaches.slice(0, 2).map(depthRadius), [16e3, 32e3])
  clipmap.levels.forEach((level, index) => {
    const centre = lightSpace(clipmap, level.worldCentre),
      snap = 2 ** (4 + index)
    for (const axis of [0, 1])
      assert.ok(
        Math.abs(centre[axis] / snap - Math.round(centre[axis] / snap)) < 1e-6,
        `level ${3 + index}`,
      )
  })
})

test("the sun's bias at rest and moving is -1.5, a local light's -1 and 1", () => {
  const { shadows } = { shadows: PAGED_SHADOW_DEFAULT_SHADOWS }
  assert.deepEqual(
    [
      ...[
        shadows.shadowResolutionLodBiasDirectional,
        shadows.shadowResolutionLodBiasDirectionalMoving,
      ],
      ...[shadows.shadowResolutionLodBiasLocal, shadows.shadowResolutionLodBiasLocalMoving],
    ],
    [-1.5, -1.5, -1, 1],
  )
  assert.equal(
    frame(new PagedShadowCacheManager(), [0, 0, 0]).levelBias,
    1.5,
    'the screen term 3, less 1.5',
  )
})

test('the settings shape the sun clipmap: its levels, depth range and coarse pages', () => {
  const shaped = mapsOf({
    shadowClipmapFirstLevel: 8,
    shadowClipmapLastLevel: 20,
    shadowClipmapZRangeScale: 500,
    shadowClipmapFirstCoarseLevel: 10,
    shadowClipmapLastCoarseLevel: 12,
    shadowMarkCoarsePagesDirectional: 1,
  })
  const clipmap = frame(new PagedShadowCacheManager(), [0, 0, 0], 1024, shaped)
  assert.deepEqual([clipmap.firstLevel, clipmap.levels.length], [8, 13])
  const maps = clipmap.cacheEntry.mapCaches
  assert.equal(maps[0].clipmap.depthRadius, 2 ** 9 * 500, 'the scale on the radius')
  const marks = (map: (typeof maps)[number], flag: number) => !!(map.projectionData.flags & flag)
  const coarse = maps.map((map) => marks(map, PAGED_SHADOW_MAP_COARSE))
  assert.deepEqual(
    coarse.map((on, k) => on && 8 + k),
    [false, false, 10, 11, 12, false, false, false, false, false, false, false, 20],
    'the levels 10 to 12 and the last',
  )
  assert.ok(
    !maps.some((map) => marks(map, PAGED_SHADOW_MAP_COARSE_KEEPS_DYNAMIC)),
    'mode 1: no keeping',
  )
  // Mode 2 keeps the coarse pages' dynamic layer; mode 0 marks no coarse page, the last included.
  const keeps = (mode: 0 | 2) =>
    frame(
      new PagedShadowCacheManager(),
      [0, 0, 0],
      1024,
      mapsOf({ shadowMarkCoarsePagesDirectional: mode }),
    ).cacheEntry.mapCaches.map((map) => [
      marks(map, PAGED_SHADOW_MAP_COARSE),
      marks(map, PAGED_SHADOW_MAP_COARSE_KEEPS_DYNAMIC),
    ])
  assert.ok(keeps(2).every(([, keeping]) => keeping))
  assert.ok(keeps(0).every(([coarsePage, keeping]) => !coarsePage && !keeping))
})

/** A movable sun's light. */
const MOVES = { ...SUN, movable: true }

/** The level bias of `light` in `cache` at scene frame `frameNumber`, a still sun's resolution bias
 *  0 and a moving one's 2, `changes` written over them. */
const movingBias = (
  cache: PagedShadowCacheManager,
  frameNumber: number,
  light: PagedShadowDirectionalLightInput = MOVES,
  changes: Parameters<typeof mapsOf>[0] = {},
) =>
  frame(
    cache,
    [0, 0, 0],
    1024,
    mapsOf(
      {
        shadowResolutionLodBiasDirectional: 0,
        shadowResolutionLodBiasDirectionalMoving: 2,
        ...changes,
      },
      frameNumber,
    ),
    light,
  ).levelBias

test('a moving sun reads the moving bias, back to its own over the active frames', () => {
  const cache = new PagedShadowCacheManager()
  const bias = (frameNumber: number, light = MOVES) => movingBias(cache, frameNumber, light)
  // The screen term is 3. Made at frame 0, the sun moves: 2 more, falling to 0 in ten frames.
  assert.deepEqual(
    [0, 5, 9, 10, 20].map((f) => bias(f)),
    [5, 4, Math.fround(3.2), 3, 3],
  )
  const turned = { ...MOVES, direction: [0.1, -0.9, 0.2] }
  assert.equal(bias(21, turned), 5, 'turned: moving again')
  assert.equal(bias(26, turned), 4, 'half way back')
})

test("a sun's move is its own: a clipmap sized anew is none, a turn while its entry was dropped is one", () => {
  const cache = new PagedShadowCacheManager()
  const bias = (frameNumber: number, light = MOVES, changes = {}) =>
    movingBias(cache, frameNumber, light, changes)
  assert.equal(bias(0), 5, 'made: moving')
  assert.equal(bias(20), 3, 'at rest')
  // A first level asked anew re-creates the clipmap's levels, not the light's pose.
  assert.equal(bias(21, MOVES, { shadowClipmapFirstLevel: 9 }), 3, 'a first level asked anew')
  // Its entry dropped (the view left), the sun turns, the view returns: the turn counts.
  cache.dropView('')
  assert.equal(bias(22, { ...MOVES, direction: [0.1, -0.9, 0.2] }), 5, 'turned while dropped')
})

test("the clipmap's bias is max(0, -1.5 + the screen term)", () => {
  // Screen term: log2(0.5 / p[0] · 16384 / width), p[0] = 1 at 90°.
  for (const width of [256, 1024, 1728, 2048, 2900, 3456, 4096, 16384]) {
    const clipmap = frame(
      new PagedShadowCacheManager(),
      [0, 0, 0],
      width,
      PAGED_SHADOW_DEFAULT_MAPS,
    )
    const expected = Math.max(0, -1.5 + Math.log2((0.5 * 16384) / width))
    assert.ok(
      Math.abs(clipmap.levelBias - expected) < 1e-6,
      `width ${width}: ${clipmap.levelBias} against ${expected}`,
    )
  }
  // The clamp holds the wide screens: 4096 px would ask -0.5, 3456 px about -0.25.
  assert.equal(frame(new PagedShadowCacheManager(), [0, 0, 0], 4096).levelBias, 0)
  assert.equal(frame(new PagedShadowCacheManager(), [0, 0, 0], 3456).levelBias, 0)
})

test('the screen term reads the drawn width, floored by the setting (0 floors nothing)', () => {
  const biasAt = (width: number, minScreenWidth: number) =>
    frame(
      new PagedShadowCacheManager(),
      [0, 0, 0],
      { width, height: width, minScreenWidth },
      PAGED_SHADOW_DEFAULT_MAPS,
    ).levelBias
  // log2(0.5 / P00 * 16384 / width) less the sun's resolution bias of 1.5 (P00 = 1 here).
  const expected = (width: number) => Math.max(0, -1.5 + Math.log2((0.5 * 16384) / width))
  assert.ok(Math.abs(biasAt(512, 0) - expected(512)) < 1e-6, 'floor 0: the drawn 512')
  assert.ok(Math.abs(biasAt(512, 1024) - expected(1024)) < 1e-6, 'floor 1024: that of 1024')
  assert.ok(Math.abs(biasAt(2048, 1024) - expected(2048)) < 1e-6, 'a floor under the drawn width')
})

test("a frame drawn below the floor keeps the floor's clipmap: levels, bias and projection data", () => {
  const eye = [3.7, 1.2, -8.4]
  const build = (viewport: PagedShadowViewport) =>
    frame(new PagedShadowCacheManager(), eye, viewport, PAGED_SHADOW_DEFAULT_MAPS)
  const projectionData = (clipmap: PagedShadowClipmap) =>
    clipmap.cacheEntry.mapCaches.map((entry) => entry.projectionData)
  // 1024 px: bias 1.5; 3456 px: the screen term is under 1.5, the clamp holds the bias at 0.
  for (const [width, height] of [
    [1024, 768],
    [3456, 2234],
  ]) {
    const display = build({ width, height })
    const half = build({ width: width / 2, height: height / 2, minScreenWidth: width })
    assert.equal(half.levelBias, display.levelBias, `${width} px: bias`)
    assert.equal(half.firstLevel, display.firstLevel)
    assert.deepEqual(half.levels, display.levels, `${width} px: levels`)
    assert.deepEqual(projectionData(half), projectionData(display), `${width} px: projection`)
    // Without the floor, half the width reads one level coarser (up to the clamp).
    const unfloored = build({ width: width / 2, height: height / 2 }).levelBias
    assert.ok(unfloored > display.levelBias, `${width} px: ${unfloored} unfloored`)
    // A floor under the drawn width changes nothing.
    const under = build({ width, height, minScreenWidth: width / 2 })
    assert.deepEqual(projectionData(under), projectionData(display))
  }
})

test("the width floor is the sun's alone: a local light keeps the drawn size", () => {
  const camera = { view: VIEW, projection: PROJECTION, perspective: true, eye: [0, 0, 0] }
  const drawn = { width: 512, height: 384 },
    floored = { ...drawn, minScreenWidth: 1024 },
    display = { width: 1024, height: 768 }
  assert.deepEqual(
    pagedShadowLocalViewData(camera, floored),
    pagedShadowLocalViewData(camera, drawn),
  )
  const spot = {
    id: 'spot',
    kind: 'spot' as const,
    position: [0, 3, -20],
    direction: [0, -1, 0],
    range: 6,
    outerCone: 0.601,
  }
  // A light just made reads its moving bias; the floor is judged at the bias it rests at.
  const still = mapsOf({ shadowResolutionLodBiasLocalMoving: 0 })
  const setup = (viewport: PagedShadowViewport) =>
    addPagedShadowLocalLightShadow(
      new PagedShadowCacheManager(),
      spot,
      [pagedShadowLocalViewData(camera, viewport)],
      still,
    )
  const data = (viewport: PagedShadowViewport) => {
    const s = setup(viewport)
    return [s.finestMip, s.cacheEntry.mapCaches.map((entry) => entry.projectionData)]
  }
  assert.deepEqual(data(floored), data(drawn))
  // The display's size would have sharpened this spot: the floor must not reach it.
  assert.ok(setup(display).finestMip < setup(drawn).finestMip)
})

test("a view's suns are the regular clipmaps its plan kept, none of another view's", () => {
  const cache = new PagedShadowCacheManager()
  const sun = frame(cache, [5, 1, 5])
  const out: PagedShadowClipmap[] = []
  assert.equal(pagedShadowViewSuns(cache, '', out), 1)
  assert.equal(out[0], sun)
  assert.deepEqual(sun.originWorld, [5, 1, 5])
  assert.equal(pagedShadowViewSuns(cache, 'other', out), 0)
  assert.equal(pagedShadowViewSuns(undefined, '', out), 0)
})
