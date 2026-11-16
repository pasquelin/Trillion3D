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
import { createShadowChanges } from '../../../../../../sdk-core/src/scene/light/shadow/changes.ts'
import { SPOT, SUN, sunSet } from '../../../../lighting/shadows/vsm/sunSet.fixture.ts'
import { vsmCacheKey } from '../../../../lighting/shadows/vsm/lightCache.ts'
import { VSM_DEFAULT_MAPS } from '../../../../lighting/shadows/vsm/mapSettings.ts'
import {
  commitVirtualShadowFrame,
  finishVirtualShadowFrame,
  markVirtualShadowRendered,
  planVirtualShadowFrame,
} from '../../../../lighting/shadows/vsm/frameSetup.ts'
import { vsmCastBoxes } from '../invalidation/castBoxes.ts'
import { vsmCastMaps } from '../invalidation/castInvalidation.ts'

/** A sun and a spot that is not distant on the kit's fake device (`sunSet`); `image` plans,
 *  commits, draws and ends an image of `viewId` as the engine does. */
function twoViews() {
  const { state, camera } = sunSet()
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
