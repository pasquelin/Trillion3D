// The ids of a frame's maps (`mapIds.ts`): two ranges as the reference lays them — the maps of one page
// (a distant light's) from id 0, in a range of fixed size, then the full maps from the end of it, the suns' first — so that a
// distant light keeps its id whatever the full maps do, and no full map's id moves with the number of distant ones; the prefiltered
// history addresses the suns from their first map.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { SceneLight } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import { perspectiveProjection } from '../../../../../math/src/projection/camera.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createPagedShadowResources } from '../../../lighting/shadows/pagedShadow/resources.ts'
import { createPagedShadowFrameState } from './frameState.ts'
import {
  commitVirtualShadowFrame,
  finishVirtualShadowFrame,
  markVirtualShadowRendered,
  planVirtualShadowFrame,
} from './frameSetup.ts'
import { PagedShadowMapIds } from './mapIds.ts'
import { PagedShadowLightCache } from './lightCache.ts'
import { PagedShadowCacheManager } from './cacheManager.ts'
import {
  PAGED_SHADOW_MAX_SINGLE_PAGE_MAPS,
  PAGED_SHADOW_RECORD_MAP_COUNT,
} from '../../../lighting/shadows/pagedShadow/constants.ts'

/** An entry of `maps` maps, distant or not (`PagedShadowLightCache.updateLocal`). */
const entryOf = (id: string, maps: number, distant = false) => {
  const entry = new PagedShadowLightCache(id, maps)
  entry.updateLocal(false, distant, false, false)
  return entry
}

test('the maps of one page take the first ids, then the suns, then the full maps, a light before the entries no light referenced', () => {
  const ids = new PagedShadowMapIds().reset()
  // Claimed in any order: the runs lie in their own.
  const fullUnreferenced = entryOf('full unreferenced', 6)
  const near = entryOf('near', 6)
  const sun = entryOf('sun', 17)
  const singleUnreferenced = entryOf('single unreferenced', 1, true)
  const far = entryOf('far', 6, true)
  ids.claim(fullUnreferenced, 'unreferenced')
  ids.claim(near, 'light')
  ids.claim(sun, 'sun')
  ids.claim(singleUnreferenced, 'unreferenced')
  ids.claim(far, 'light')
  ids.seal()
  const at = [far, singleUnreferenced, sun, near, fullUnreferenced].map((e) => ids.firstIdOf(e))
  const full = PAGED_SHADOW_MAX_SINGLE_PAGE_MAPS
  assert.deepEqual(at, [0, 6, full, full + 17, full + 23])
  assert.equal(ids.mapCount, full + 29, 'the slots, up to the last full map')
  assert.equal(ids.claimedCount, 36)
  assert.equal(ids.singleCount, 7)
  assert.equal(ids.sunBase, full, 'the suns lie from the end of the single-page range')
  // The same lights again, with another number of full maps: the single-page maps keep their ids.
  ids.reset()
  ids.claim(far, 'light')
  ids.claim(entryOf('other', 12), 'light')
  ids.claim(entryOf('sun', 17), 'sun')
  ids.seal()
  assert.equal(ids.firstIdOf(far), 0)
  // The full maps keep their ids when a distant light comes or goes.
  const lamp = entryOf('lamp', 6)
  ids.reset()
  ids.claim(lamp, 'light')
  ids.seal()
  const alone = ids.firstIdOf(lamp)
  ids.reset()
  ids.claim(far, 'light')
  ids.claim(lamp, 'light')
  ids.seal()
  assert.equal(ids.firstIdOf(lamp), alone)
  assert.equal(ids.mapCount, PAGED_SHADOW_MAX_SINGLE_PAGE_MAPS + 6)
  // Only distant lights: the slots end with them.
  ids.reset()
  ids.claim(far, 'light')
  ids.seal()
  assert.deepEqual([ids.mapCount, ids.claimedCount], [6, 6])
})

test('nothing moves until the claims are committed, and the ids more than a record names are refused', () => {
  const cache = new PagedShadowCacheManager()
  const lamp = cache.lightEntryFor('lamp', 6)
  lamp.moveToMapId(4)
  const ids = new PagedShadowMapIds().reset()
  ids.claim(lamp, 'light')
  ids.seal()
  assert.deepEqual([lamp.mapId, lamp.prevMapId], [4, -1], 'claimed, not moved')
  assert.equal(ids.nextMapCount, 10, 'the next-map data under its previous ids is known at once')
  cache.commitIds(ids)
  assert.deepEqual([lamp.mapId, lamp.prevMapId], [PAGED_SHADOW_MAX_SINGLE_PAGE_MAPS, 4])
  ids.reset()
  assert.equal(ids.exhausted, false)
  ids.claim(entryOf('whole', PAGED_SHADOW_RECORD_MAP_COUNT - PAGED_SHADOW_MAX_SINGLE_PAGE_MAPS), 'light')
  ids.seal()
  assert.equal(ids.exhausted, false)
  ids.claim(entryOf('one more', 1), 'light')
  ids.seal()
  assert.equal(ids.exhausted, true)
  ids.reset()
  ids.claim(entryOf('too many distant', PAGED_SHADOW_MAX_SINGLE_PAGE_MAPS + 1, true), 'light')
  ids.seal()
  assert.equal(ids.exhausted, true, 'more maps of one page than their range holds')
  ids.reset()
  assert.equal(ids.exhausted, false, 'a new frame starts over')
})

// The plan gives a distant light's maps the first ids, the suns the run after them, the other lights'
// the rest; the same lights asked again keep their ids, and a full-map light that comes does not move a
// distant one.
test('a plan lays the ids by range: the distant lights, the sun, then the lights in view', () => {
  const { device } = fakeDevice({ limits: { maxStorageBufferBindingSize: 1 << 27 } })
  const res = createPagedShadowResources(device, { coverMode: 'suns', fullMapCapacity: 63, poolPages: 256 })
  const state = createPagedShadowFrameState(device, res)
  const view = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  const camera = {
    ...{ view, eye: [0, 0, 0], perspective: true },
    projection: perspectiveProjection(new Float64Array(16), 90, 1, 0.1, 1),
  }
  const base = { color: [1, 1, 1] as [number, number, number], intensity: 1, castsShadow: true }
  const sun: SceneLight = { ...base, id: 'sun', kind: 'directional', direction: [0, -1, 0] }
  const lamp = (id: string, z: number, range: number): SceneLight => ({
    ...{ ...base, id, kind: 'point', range },
    position: [0, 3, z],
  })
  const far = lamp('far', -6000, 1)
  const plan = (lights: SceneLight[]) => {
    const frame = planVirtualShadowFrame(
      state,
      lights.map((light) => ({ light })),
      camera,
      { width: 1000, height: 1000 },
    )
    commitVirtualShadowFrame(state, frame)
    markVirtualShadowRendered(frame, frame.lights)
    finishVirtualShadowFrame(state, frame)
    return new Map(frame.lights.map((l) => [l.id, l]))
  }
  const first = plan([lamp('near', -10, 5), far, sun])
  assert.equal(first.get('far')!.entry.distant, true, 'a small lamp far away is distant')
  assert.equal(first.get('near')!.entry.distant, false)
  // A point light's maps are its cube's six faces, a distant one's six pages.
  const [run, suns] = [first.get('far')!.count, first.get('sun')!.count]
  assert.equal(run, 6)
  assert.deepEqual(
    ['far', 'sun', 'near'].map((id) => first.get(id)!.firstId),
    [0, PAGED_SHADOW_MAX_SINGLE_PAGE_MAPS, PAGED_SHADOW_MAX_SINGLE_PAGE_MAPS + suns],
    'the distant lamp’s run, then the sun, then the full maps, from the end of the single-page range',
  )
  // Another lamp in view: the distant lamp keeps its id.
  const second = plan([lamp('near', -10, 5), lamp('other', -12, 5), far, sun])
  assert.equal(second.get('far')!.firstId, 0)
})

test('a new frame names none of the entries the last one claimed: a light that left is held by no slot', () => {
  const ids = new PagedShadowMapIds()
  const left = entryOf('left', 2),
    stays = entryOf('stays', 1)
  ids.reset()
  ids.claim(stays, 'light')
  ids.claim(left, 'light')
  ids.seal()
  ids.reset()
  ids.claim(stays, 'light')
  ids.seal()
  assert.equal(ids.claims[0].entry, stays)
  assert.equal(ids.claims[1].entry, undefined, 'the slot past the claims names no entry')
})
