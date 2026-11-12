// A change box declared at one view's image reaches every cached map that drew what moved,
// whichever view's plan reads it (`planVsmFrame`): the world's change list (`createShadowChanges`)
// is read by the next plan of any view, as one record a box that stales every view
// (`vsmCastBoxes`), over every map the cache holds that may keep cached pages (`vsmCastMaps`).
// That covers each view's own sun clipmaps — those of a view not drawn now, claimed as unseen by
// the frame — and the local lights' maps every view shares. The plan then empties the list
// (`settled`), and nothing declares it again. A distant lamp keeps nothing the stale reaches: the
// same list moves its turn's stamp (`followDistantWorld`). This test reads the engine as it stands:
// it holds what a crowd's shadows are told of once an image (`bankShadows.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { SceneLight } from '../../../../../../sdk-core/src/scene/light/contracts.ts'
import { createShadowChanges } from '../../../../../../sdk-core/src/scene/light/shadow/changes.ts'
import { perspectiveProjection } from '../../../../../../math/src/projection/camera.ts'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createVsmResources } from '../resources.ts'
import { createVsmFrameState } from '../frameState.ts'
import { vsmCacheKey } from '../lightCache.ts'
import { VSM_DEFAULT_MAPS } from '../mapSettings.ts'
import {
  commitVirtualShadowFrame,
  finishVirtualShadowFrame,
  markVirtualShadowRendered,
  planVirtualShadowFrame,
} from '../frameSetup.ts'
import { vsmCastBoxes } from '../invalidation/castBoxes.ts'
import { vsmCastMaps } from '../invalidation/castInvalidation.ts'

const SUN: SceneLight = {
  ...{ id: 'sun', kind: 'directional', direction: [0, -1, 0.2], color: [1, 1, 1] },
  ...{ intensity: 1, castsShadow: true },
}
const SPOT: SceneLight = {
  ...{ id: 'spot', kind: 'spot', position: [0, 3, -4], direction: [0, -1, 0], range: 10 },
  ...{ outerConeAngle: 0.6, innerConeAngle: 0.2, color: [1, 1, 1] },
  ...{ intensity: 1, castsShadow: true },
}

/** A sun and a spot that is not distant on the kit's fake device; `image` plans, commits, draws
 *  and ends an image of `viewId` as the engine does. */
function twoViews() {
  const { device } = fakeDevice({
    limits: { maxStorageBufferBindingSize: 1 << 27, maxBufferSize: 1 << 27 },
  })
  const res = createVsmResources(device, {
    coverMode: 'suns',
    fullMapCapacity: 127,
    sunMapCapacity: 35,
    poolPages: 256,
  })
  const state = createVsmFrameState(device, res)
  const camera = {
    ...{ view: new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -2, 0, 1]) },
    ...{ projection: perspectiveProjection(new Float64Array(16), 60, 4 / 3, 0.1, 1) },
    ...{ eye: [0, 2, 0], perspective: true },
  }
  const shadows = { ...VSM_DEFAULT_MAPS.shadows, shadowDistantLightMode: 0 }
  let frame = 0
  const image = (viewId: string) => {
    state.maps = { ...VSM_DEFAULT_MAPS, shadows, frame: ++frame, sceneFrame: frame }
    const lights = [{ light: SUN }, { light: SPOT }]
    const plan = planVirtualShadowFrame(
      state,
      lights,
      { ...camera, viewId },
      { width: 800, height: 600 },
    )
    assert.equal(plan.overflow, false, 'the tables hold the plan')
    commitVirtualShadowFrame(state, plan)
    markVirtualShadowRendered(plan, plan.lights)
    finishVirtualShadowFrame(state, plan)
  }
  return { state, image }
}

test('a change box declared at one view’s image stales the maps of every view and of every shared lamp, read once', () => {
  const { state, image } = twoViews()
  for (const view of ['', 'pane', '', 'pane']) image(view)
  const changes = createShadowChanges(16)
  changes.worldChanged([-1, -1, -1], [1, 1, 1])
  // The next plan, the main view's, reads the box before it empties the list.
  const boxes = vsmCastBoxes(state.cache, changes)
  const maps = vsmCastMaps(state.cache, boxes, undefined)
  changes.settled()
  assert.ok(boxes && maps, 'a box, over the maps that may keep cached pages')
  assert.equal(new Uint32Array(boxes.words.buffer)[7], 0xffffffff, 'its record stales every view')
  const staled = new Set(maps)
  for (const key of [vsmCacheKey('sun', ''), vsmCacheKey('sun', 'pane'), vsmCacheKey('spot')]) {
    const entry = state.cache.entries.get(key)!
    assert.ok(entry.mapId >= 0, `${key} holds an id`)
    for (let i = 0; i < entry.mapCaches.length; i++)
      assert.ok(staled.has(entry.mapId + i), `${key}: map ${i} staled`)
  }
  assert.equal(vsmCastBoxes(state.cache, changes), null, 'and the list read once')
})
