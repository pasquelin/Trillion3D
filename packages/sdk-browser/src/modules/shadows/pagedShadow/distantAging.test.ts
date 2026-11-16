// The distant lights over frames: the last mip alone, drawn once and kept, then again one light a frame
// while the world changes — a still world's turns draw nothing (`distantWorld.ts`). Red at the base
// for the two tests of a still world: every turn drew its light again, and a still view never rested.
// Turns go to the lights a plan draws, once a scene frame for each view (`giveDistantTurns`): red where
// one schedule turned over every light at each image of any view, and two views drawn in turn could
// leave each one's lights waiting for a turn that always fell on the other's plans. A scene frame is
// a main view's image (`pagedShadowMapSettings`): red where it was the image number, which a capture's images
// aside move, so that a view drawn again inside one main image gave its turns again.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { pagedShadowMapSettings } from '../../../lighting/shadows/pagedShadow/frame/pagedShadowMapSettings.ts'
import {
  PAGED_SHADOW_MAP_COARSE,
  PAGED_SHADOW_MIPS,
  PAGED_SHADOW_MAX_SINGLE_PAGE_MAPS,
} from '../../../lighting/shadows/pagedShadow/constants.ts'
import { PagedShadowCacheManager } from './cacheManager.ts'
import { pagedShadowCacheKey } from './lightCache.ts'
import { PagedShadowMapIds } from './mapIds.ts'
import { PAGED_SHADOW_DEFAULT_SHADOWS } from '../../../lighting/shadows/pagedShadow/mapSettings.ts'
import { claimFrame } from './cacheAging.fixture.ts'
import { PROJECTION, VIEW, mapsOf } from './clipmap.fixture.ts'
import { giveDistantTurns } from './distantLights.ts'
import { addPagedShadowLocalLightShadow, pagedShadowLocalViewData } from './localLight.ts'
import { collectUntil } from '../../../../../sdk-core/src/runtime/collect.fixture.ts'

const PAGED_SHADOW_LIGHT_KEEP_FRAMES =
  PAGED_SHADOW_DEFAULT_SHADOWS.shadowCacheMaxLightAgeSinceLastRequest

const EYE_VIEW = pagedShadowLocalViewData(
  { view: VIEW, projection: PROJECTION, perspective: true, eye: [0, 0, 0] },
  { width: 1024, height: 768 },
)
/** A point light `z` metres ahead of the eye, of range 6. */
const lamp = (id: string, z: number, x = 0) => ({
  ...{ id, kind: 'point' as const, position: [x, 3, z], range: 6 },
})
/** A light's setup in a plan. */
type Setup = ReturnType<typeof addPagedShadowLocalLightShadow>

/** The frames of `lights` under the settings `changes`, as the plan sets them up
 *  (`planPagedShadowMaps`): the world read (`followDistantWorld`) — changed on the frames
 *  `changed` names, every frame by default —, every light's setup, the turns the plan gives
 *  (`giveDistantTurns`), then the raster marking rendered the lights it draws, those not fully
 *  cached (`rasterLights`): a light no turn drew keeps the stamp of its own last draw. Each frame's
 *  lights drawn again — their maps invalidated before the frame ended — by id. */
function distantFrames(
  lights: (frame: number) => (ReturnType<typeof lamp> & { movable?: boolean })[],
  changes: Parameters<typeof mapsOf>[0],
  count: number,
  changed: (frame: number) => boolean = () => true,
) {
  const cache = new PagedShadowCacheManager()
  const drawn: string[][] = []
  const setups: Setup[][] = []
  for (let n = 1; n <= count; n++) {
    const maps = mapsOf(changes, n)
    cache.world.note(n, [0], '', VIEW, changed(n))
    cache.beginFrame(n)
    const now = lights(n).map((light) =>
      addPagedShadowLocalLightShadow(cache, light, [EYE_VIEW], maps),
    )
    giveDistantTurns(cache, now, maps.shadows.shadowMaxDistantUpdatePerFrame, n, '')
    drawn.push(now.filter((s) => s.cacheEntry.isInvalidated()).map((s) => s.cacheEntry.lightId))
    for (const [k, { cacheEntry }] of now.entries()) {
      cacheEntry.moveToMapId(6 * k)
      if (!cacheEntry.isFullyCached()) cacheEntry.markRendered(n)
    }
    setups.push(now)
    cache.keepFrameForNext(null)
  }
  return { cache, drawn, setups }
}

const FAR = () => [lamp('a', -300), lamp('b', -300, 1), lamp('c', -300, 2)]

test('a distant light takes the last mip alone with its page always marked, whatever the coarse mode', () => {
  for (const marks of [0, 1, 2]) {
    const { setups } = distantFrames(FAR, { shadowMarkCoarsePagesLocal: marks }, 1)
    for (const { cacheEntry, finestMip } of setups[0]) {
      assert.ok(cacheEntry.distant, 'it is distant')
      assert.equal(finestMip, PAGED_SHADOW_MIPS - 1, 'the last mip')
      for (const map of cacheEntry.mapCaches)
        assert.ok(map.projectionData.flags & PAGED_SHADOW_MAP_COARSE, `marked, mode ${marks}`)
    }
  }
  // The modes: 0 none is, 1 those of the last mip alone, 2 all of them.
  const near = [lamp('near', -3)]
  const is = (mode: 0 | 1 | 2) =>
    distantFrames(() => near, { shadowDistantLightMode: mode }, 1).setups[0][0]
  assert.equal(is(0).cacheEntry.distant, false)
  assert.ok(
    is(1).finestMip < PAGED_SHADOW_MIPS - 1 && !is(1).cacheEntry.distant,
    'a near light is not',
  )
  assert.ok(
    is(2).cacheEntry.distant && is(2).finestMip === PAGED_SHADOW_MIPS - 1,
    'forced: the last mip',
  )
  assert.equal(
    distantFrames(FAR, { shadowDistantLightMode: 0 }, 1).setups[0][0].cacheEntry.distant,
    false,
  )
})

/** Frames drawn before a distant light is kept: its first, and the one after it that turns its
 *  uncached maps cached (`PagedShadowLightCache.updateCommon`). */
const WARM_UP = 2

test('a distant light is drawn once and kept, then again one light a frame, the longest kept first', () => {
  const { drawn, cache } = distantFrames(FAR, {}, WARM_UP + 8)
  assert.deepEqual(drawn.slice(0, WARM_UP), [
    ['a', 'b', 'c'],
    ['a', 'b', 'c'],
  ])
  // Each later frame draws one: every light has its turn before any has a second.
  const turns = drawn.slice(WARM_UP)
  assert.ok(
    turns.every((ids) => ids.length === 1),
    JSON.stringify(turns),
  )
  for (let k = 0; k + 3 <= turns.length; k += 3)
    assert.deepEqual(new Set(turns.slice(k, k + 3).flat()), new Set(['a', 'b', 'c']), `round ${k}`)
  // Between its turns a light is fully cached, so the casters' invalidations leave it alone.
  for (const entry of cache.entries.values()) {
    assert.ok(entry.isFullyCached())
    assert.equal(entry.mayHoldCachedPages(), false)
  }
  const near = distantFrames(() => [lamp('n', -3)], { shadowDistantLightMode: 0 }, 3)
  const nearEntry = near.cache.entries.get(pagedShadowCacheKey('n'))!
  assert.equal(nearEntry.mayHoldCachedPages(), true, 'a near light may')
})

test('the distant updates a frame: all of them for -1, none for 0 — then only a moved light is drawn', () => {
  const later = (drawn: string[][]) => drawn.slice(WARM_UP)
  const all = distantFrames(FAR, { shadowMaxDistantUpdatePerFrame: -1 }, WARM_UP + 2)
  assert.deepEqual(later(all.drawn), [
    ['a', 'b', 'c'],
    ['a', 'b', 'c'],
  ])
  const none = distantFrames(FAR, { shadowMaxDistantUpdatePerFrame: 0 }, WARM_UP + 5)
  assert.deepEqual(later(none.drawn), [[], [], [], [], []], 'never again')
  const two = distantFrames(FAR, { shadowMaxDistantUpdatePerFrame: 2 }, WARM_UP + 3)
  assert.deepEqual(
    later(two.drawn).map((ids) => ids.length),
    [2, 2, 2],
  )
  // A light that moves is drawn at once, scheduled or not.
  const moved = distantFrames(
    (frame) => [lamp('a', -300), lamp('b', frame < WARM_UP + 3 ? -300 : -301)],
    { shadowMaxDistantUpdatePerFrame: 0 },
    WARM_UP + 4,
  )
  // Drawn as it moves, and once more as its uncached maps turn cached (`WARM_UP`).
  assert.deepEqual(later(moved.drawn), [[], [], ['b'], ['b']])
})

test("a still world's turns draw nothing; a change has each light drawn again on its turn, as before, until each was drawn since", () => {
  const { drawn } = distantFrames(FAR, {}, WARM_UP + 9, (frame) => frame === WARM_UP + 4)
  const turns = drawn.slice(WARM_UP)
  assert.deepEqual(turns.slice(0, 3), [[], [], []], 'a still world: its turns draw nothing')
  // The frame of the change and the two after it: one light each, the longest kept first.
  const after = turns.slice(3, 6)
  assert.deepEqual(
    after.map((ids) => ids.length),
    [1, 1, 1],
  )
  assert.deepEqual(new Set(after.flat()), new Set(['a', 'b', 'c']), 'each light once')
  assert.deepEqual(turns.slice(6), [[], [], []], 'each drawn since the change: still again')
})

test('a distant light whose resolution bias still falls after it moved is drawn on its turns until drawn at its still bias', () => {
  // A movable lamp that moves at frame 3, its bias falling back over 4 frames after.
  const moving = (frame: number) => [{ ...lamp('a', -300, frame >= 3 ? 1 : 0), movable: true }]
  const { drawn } = distantFrames(moving, { shadowLightActiveFrameCount: 4 }, 10, () => false)
  // Frames 1-4: made, turned cached, moved, turned cached; 5-7: its bias falls, its turn draws it;
  // 8-10: drawn at its still bias, its turns draw nothing.
  assert.deepEqual(
    drawn.map((ids) => ids.length),
    [1, 1, 1, 1, 1, 1, 1, 0, 0, 0],
  )
})

/** The plans of the cache `cache`, its frames stamped on from `from`: each the lights a plan of
 *  `view` drawing `lights` in the scene frame `scene` gives turns to, one a scene frame, the world
 *  changed for it where `changed`; the raster then draws those not fully cached. */
function turnsOf(cache: PagedShadowCacheManager, from: number) {
  let stamp = from
  return (view: string, lights: Setup[], scene: number, changed = false) => {
    const at = ++stamp
    cache.world.note(at, [0], '', VIEW, changed)
    cache.beginFrame(at, view)
    giveDistantTurns(cache, lights, 1, scene, view)
    const given = lights.filter((s) => s.cacheEntry.isInvalidated())
    for (const { cacheEntry } of lights)
      if (!cacheEntry.isFullyCached()) cacheEntry.markRendered(at)
    return given.map((s) => s.cacheEntry.lightId)
  }
}

test("each view's plan gives turns once a scene frame, to the lights it draws alone; a light another view drew since is owed nothing", () => {
  const { cache, setups } = distantFrames(FAR, {}, WARM_UP)
  const [a, b, c] = setups[WARM_UP - 1]
  const plan = turnsOf(cache, WARM_UP)
  // The world changes: each view turns its own lights in the same scene frame, once — the main
  // view planned again in it turns none, `c` owed all the same.
  const third = [plan('', [a], 3, true), plan('side', [b, c], 3), plan('', [c], 3)]
  assert.deepEqual(third, [['a'], ['b'], []])
  assert.deepEqual([plan('', [a], 4), plan('side', [b, c], 4)], [[], ['c']], 'the next scene frame')
  // A light both views draw: the first turns it, the second owes it nothing.
  assert.deepEqual([plan('', [b], 5, true), plan('side', [b, c], 5)], [['b'], ['c']])
})

test("a capture's images aside share the scene frame of the main image before them: its view gives its turns once, however many it draws — the scene frame is the main view's image count, which no other image moves", () => {
  const { cache, setups } = distantFrames(FAR, {}, WARM_UP)
  const [a, b, c] = setups[WARM_UP - 1]
  const plan = turnsOf(cache, WARM_UP)
  // The session as the maps' settings read it (`pagedShadowMapSettings`): every image drawn numbered, the
  // main view's counted apart (`countMainImage`), on from the warm-up's.
  const rt = { context: {}, run: { frame: WARM_UP }, views: { mainImages: WARM_UP } }
  const image = (view: string, lights: Setup[], changed = false) => {
    rt.run.frame++
    if (view === '') rt.views.mainImages++
    const { sceneFrame } = pagedShadowMapSettings(rt as unknown as WebgpuPagesRuntime)
    return plan(view, lights, sceneFrame, changed)
  }
  // The world changes at a main image of `a`; a capture of `b` and `c` draws three images aside.
  const aside = () => image('aside', [b, c])
  assert.deepEqual([image('', [a], true), aside(), aside(), aside()], [['a'], ['b'], [], []])
  assert.deepEqual([image('', [a]), aside()], [[], ['c']], 'the next main image: its turn again')
})

test('the unseen entries are given ids a run at a time: the maps of one page first, then the full maps’', () => {
  const cache = new PagedShadowCacheManager()
  const full = cache.lightEntryFor('full', 6)
  const far = cache.lightEntryFor('far', 6)
  far.updateLocal(true, true, false, false)
  const ids = new PagedShadowMapIds()
  cache.beginFrame(1)
  claimFrame(cache, ids)
  assert.deepEqual(
    [full.mapId, far.mapId],
    [PAGED_SHADOW_MAX_SINGLE_PAGE_MAPS, 0],
    'the maps of one page first, the full maps from the end of their range',
  )
  // An entry that aged out goes at the commit, whatever its run.
  cache.beginFrame(PAGED_SHADOW_LIGHT_KEEP_FRAMES + 2)
  claimFrame(cache, ids)
  assert.deepEqual([...cache.entries.keys()], [])
})

test('a distant light given its turn is named by no pick once its plan gave the turns: removed after it, it is let go though no later plan gives turns', async () => {
  const cache = { cacheEnabled: true, takeTurns: () => true, world: { changedAt: 1 } }
  const light = (() => {
    const entry = {
      ...{ scheduledFrame: -1, mapCaches: [], owesTurn: () => true },
      ...{ markScheduled() {}, invalidate() {} },
    }
    giveDistantTurns(cache as never, [{ cacheEntry: entry as never }], 1, 5, '')
    return new WeakRef(entry)
  })()
  assert.ok(await collectUntil(() => !light.deref()), 'the picks hold it no longer')
})
