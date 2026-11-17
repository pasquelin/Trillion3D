// A lamp no lit point of the frame is in reach of costs nothing: its sphere wholly behind
// one plane of the view one pixel wider, it takes no map, no page and no projection, its cache
// waiting unreferenced. A lamp whose sphere touches the view projects.
// The gates of a local light's shadow are `lightSeenGate.test.ts`'s.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { SceneLight } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createPagedShadowResources } from '../../../lighting/shadows/pagedShadow/resources.ts'
import { LIGHT_KIND } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import { spotConesOf } from '../../../../../sdk-core/src/scene/light/fields.ts'
import { PAGED_SHADOW_MAP_UNSEEN } from '../../../lighting/shadows/pagedShadow/constants.ts'
import { createPagedShadowFrameState } from './frameState.ts'
import { pagedShadowCacheKey } from './lightCache.ts'
import {
  commitPagedShadowMaps,
  finishPagedShadowMaps,
  markPagedShadowMapsRendered,
  planPagedShadowMaps,
} from './frameSetup.ts'
import { pagedShadowLightSeen } from '../../../lighting/shadows/pagedShadow/seenLights.ts'
import { PAGED_SHADOW_DEFAULT_MAPS } from '../../../lighting/shadows/pagedShadow/mapSettings.ts'
import { HEIGHT, WIDTH, lamp, lampAt, planes, projection, view } from './lightSeen.fixture.ts'

test('a lamp behind the eye is not seen; a sun always is', () => {
  assert.equal(pagedShadowLightSeen(lamp([0, 0, 20], 5), 0, planes), false)
  assert.equal(
    pagedShadowLightSeen(lamp([0, 0, 2], 5), 0, planes),
    true,
    'its sphere holds the eye',
  )
  const sun: SceneLight = { ...lamp([0, 0, 20], 1), kind: 'directional', direction: [0, -1, 0] }
  assert.equal(pagedShadowLightSeen(sun, 0, planes), true)
})

test('a sphere that touches the view one pixel wider is seen, one past it is not', () => {
  // At depth 10 the left plane x = −10 lies 10/√2 from a centre on x = −20, y = 0: a pixel wider
  // moves it by 10·(2/1000)/√2.
  const gap = 10 / Math.SQRT2,
    pixel = (10 * 0.002) / Math.SQRT2
  assert.equal(
    pagedShadowLightSeen(lamp([-20, 0, -10], gap + pixel / 2), 0, planes),
    true,
    'in the pixel',
  )
  assert.equal(pagedShadowLightSeen(lamp([-20, 0, -10], gap + 2 * pixel), 0, planes), true)
  assert.equal(pagedShadowLightSeen(lamp([-20, 0, -10], gap - 2 * pixel), 0, planes), false)
})

test('a lamp not visible takes no map and marks no page: its entry waits unreferenced', () => {
  const { device } = fakeDevice({ limits: { maxStorageBufferBindingSize: 1 << 27 } })
  const res = createPagedShadowResources(device, {
    coverMode: 'suns',
    fullMapCapacity: 63,
    poolPages: 256,
  })
  const state = createPagedShadowFrameState(device, res)
  const camera = { view, projection, eye: [0, 0, 0], perspective: true }
  const viewport = { width: WIDTH, height: HEIGHT }
  const seen = lamp([0, 0, -10], 5),
    behind = { ...lamp([0, 0, 20], 5), id: 'behind' }
  const plan = (visible: boolean) => {
    const frame = planPagedShadowMaps(
      state,
      [{ light: seen }, { light: behind, visible }],
      camera,
      viewport,
    )
    commitPagedShadowMaps(state, frame)
    markPagedShadowMapsRendered(frame, frame.lights)
    finishPagedShadowMaps(state, frame)
    return frame
  }
  const first = plan(true).lights
  assert.deepEqual(
    first.map((l) => l.id),
    ['lamp', 'behind'],
  )
  // The plan made a record a light every frame: now held, each rewritten whole.
  const held = first[1],
    again = plan(true).lights
  assert.equal(again[1], held, 'the same record')
  assert.deepEqual([held.id, !!held.local, held.clipmap], ['behind', true, undefined])
  const culled = plan(pagedShadowLightSeen(behind, 1, planes))
  assert.deepEqual(
    culled.lights.map((l) => l.id),
    ['lamp'],
    'only the seen lamp has maps',
  )
  const entry = [...state.cache.entries.values()].find((e) => e.lightId === 'behind')
  assert.ok(entry && entry.mapId >= 0, 'the culled lamp keeps its cache entry')
  assert.ok(
    entry.mapCaches.every((map) => map.projectionData.flags & PAGED_SHADOW_MAP_UNSEEN),
    'flagged unreferenced: its coarse pages are not marked (pagedShadowMarkCoarse)',
  )
})

test('a rectangle that casts takes the six faces of a point light’s cube, its rotation keying its cache', () => {
  const { device } = fakeDevice({ limits: { maxStorageBufferBindingSize: 1 << 27 } })
  const res = createPagedShadowResources(device, {
    coverMode: 'suns',
    fullMapCapacity: 63,
    poolPages: 256,
  })
  const state = createPagedShadowFrameState(device, res)
  const camera = { view, projection, eye: [0, 0, 0], perspective: true }
  const viewport = { width: WIDTH, height: HEIGHT }
  const panel: SceneLight = {
    ...lamp([0, 0, -10], 5),
    ...{ id: 'panel', kind: 'rect', direction: [0, 0, 1], right: [1, 0, 0], size: [2, 1] },
  }
  const point = { ...lamp([0, 0, -10], 5), id: 'point' }
  // Each plan is the next scene frame: a light is moving at the frame its pose changed at.
  let scene = 0
  const plan = (light: SceneLight) => {
    state.maps = { ...PAGED_SHADOW_DEFAULT_MAPS, frame: scene, sceneFrame: scene++ }
    const frame = planPagedShadowMaps(state, [{ light }, { light: point }], camera, viewport)
    commitPagedShadowMaps(state, frame)
    markPagedShadowMapsRendered(frame, frame.lights)
    finishPagedShadowMaps(state, frame)
    return frame.lights.find((l) => l.id === light.id)!
  }
  const first = plan(panel)
  assert.deepEqual([first.kind, first.count, !!first.local], ['rect', 6, true])
  const twin = state.cache.entries.get(pagedShadowCacheKey('point'))!
  first.entry.mapCaches.forEach((map, face) => {
    const data = map.projectionData
    assert.deepEqual(
      data.shiftedToClip,
      twin.mapCaches[face].projectionData.shiftedToClip,
      `${face}`,
    )
    assert.equal(data.lightKind, LIGHT_KIND.rect)
    assert.equal(data.emitterSize, 0, 'a rectangle has no source radius')
  })
  assert.equal(twin.mapCaches[0].projectionData.lightKind, LIGHT_KIND.point)
  // A rectangle at rest keeps its pages (its frame is cached); turned, or rolled, it starts again
  // (drawn uncached), as a light whose transform changed does.
  assert.equal(plan(panel).entry.isUncached, false, 'at rest')
  assert.equal(plan({ ...panel, direction: [1, 0, 0], right: [0, 0, 1] }).entry.isUncached, true)
  assert.equal(plan({ ...panel, direction: [1, 0, 0], right: [0, 0, 1] }).entry.isUncached, false)
  assert.equal(
    plan({ ...panel, direction: [1, 0, 0], right: [0, 1, 0] }).entry.isUncached,
    true,
    'rolled',
  )
})

test('a spot’s map is as wide as the outer cone the lighting lights it by, whatever its inner cone', () => {
  const { device } = fakeDevice({ limits: { maxStorageBufferBindingSize: 1 << 27 } })
  const res = createPagedShadowResources(device, {
    coverMode: 'suns',
    fullMapCapacity: 63,
    poolPages: 256,
  })
  const state = createPagedShadowFrameState(device, res)
  const camera = { view, projection, eye: [0, 0, 0], perspective: true }
  const viewport = { width: WIDTH, height: HEIGHT }
  for (const outerConeAngle of [0.3, 0.7, 0.9, 1.1])
    for (const innerConeAngle of [undefined, 0.5 * outerConeAngle, outerConeAngle]) {
      const spot = {
        ...lampAt('spot', 10, 5),
        id: 'spot',
        outerConeAngle,
        innerConeAngle,
      } as SceneLight
      const frame = planPagedShadowMaps(state, [{ light: spot }], camera, viewport)
      commitPagedShadowMaps(state, frame)
      markPagedShadowMapsRendered(frame, frame.lights)
      finishPagedShadowMaps(state, frame)
      const scale = frame.lights[0].entry.mapCaches[0].projectionData.lightViewToClip[0]
      assert.equal(
        scale,
        Math.fround(1 / Math.tan(spotConesOf(spot)[1])),
        `${outerConeAngle} ${innerConeAngle}`,
      )
    }
})
