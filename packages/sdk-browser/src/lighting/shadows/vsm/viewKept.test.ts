// A view is kept — its next image no fill of its shadow maps (`shadowsFill`), one command buffer —
// only while the shadows' cache holds what the frame it last kept drew (`VsmCacheManager.restart`).
// Whatever drops that, inside the view's own frame or behind its back, makes the view's next image a
// fill, cut in parts as its first was. Red at the base: a frame end kept its view after that frame
// emptied the cache (a descent budget raised past its raster) or drew none of its pages (a raster
// skipped while the shadows' tessellation compiles), and its next image redrew every page from
// nothing in one command buffer.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { SceneLight } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import { perspectiveProjection } from '../../../../../math/src/projection/camera.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { shadowsFill } from '../../../frame/render/imageCut.ts'
import { createVsmResources } from './resources.ts'
import { createVsmFrameState } from './frameState.ts'
import { vsmCacheKey } from './lightCache.ts'
import { VSM_DEFAULT_MAPS } from './mapSettings.ts'
import {
  commitVirtualShadowFrame,
  finishVirtualShadowFrame,
  markVirtualShadowRendered,
  planVirtualShadowFrame,
} from './frameSetup.ts'

const SUN: SceneLight = {
  ...{ id: 'sun', kind: 'directional', direction: [0, -1, 0.2], color: [1, 1, 1] },
  ...{ intensity: 1, castsShadow: true },
}

/** How an image's shadows end: drawn and kept; `skipped`, its raster skipped (the shadows'
 *  tessellation compiling, `vsmShadowTessellation`); `emptied`, the cache emptied past its raster
 *  (the descent asked past its budget, `followDescentPeak`). */
type Ending = 'drawn' | 'skipped' | 'emptied'

/** A sun's shadows on the kit's fake device, and the images of its views as the engine plans and
 *  ends them (`planVsmFrame`, `encodeVsmFrame`, `finishVsmFrame`). */
function sunViews() {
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
  /** The plan of an image of `viewId`, set up and not committed. */
  const plan = (viewId: string) =>
    planVirtualShadowFrame(
      state,
      [{ light: SUN }],
      { ...camera, viewId },
      { width: 800, height: 600 },
    )
  /** One image of `viewId`, planned and committed, ended as `ending` says: whether its maps fill,
   *  read where the image cut reads it (`encodeDirectLights`). The lights are marked rendered as
   *  the raster is about to draw them (`encodeRasterWork`), before the raster is skipped or the
   *  cache emptied past it: a skipped one only leaves the frame not drawn (`renderedPlan`). */
  function image(viewId: string, ending: Ending = 'drawn') {
    const planned = plan(viewId)
    assert.equal(planned.overflow, false, 'the tables hold the plan')
    commitVirtualShadowFrame(state, planned)
    const vsm = { state, plan: planned } as unknown as Parameters<typeof shadowsFill>[0]
    const filled = shadowsFill(vsm, viewId)
    markVirtualShadowRendered(planned, planned.lights)
    if (ending === 'emptied') state.cache.invalidate()
    finishVirtualShadowFrame(state, planned, ending !== 'skipped')
    return filled
  }
  return { state, plan, image }
}

/** The images of `views` drawn twice in turn: each view's maps drawn once and kept. */
function settle(image: (viewId: string) => boolean, views: readonly string[]) {
  const first = views.map((view) => image(view))
  const second = views.map((view) => image(view))
  return [first, second]
}

test('a frame whose cache is emptied past its raster keeps no frame of its view: the next image of every view fills, cut', () => {
  const { image } = sunViews()
  assert.deepEqual(settle(image, ['view1', '']), [
    [true, true],
    [false, false],
  ])
  assert.equal(image('', 'emptied'), false, 'its plan found its maps kept')
  assert.deepEqual([image(''), image('view1')], [true, true], 'every page drawn from nothing')
  assert.deepEqual([image(''), image('view1')], [false, false], 'those fills kept')
})

test("a frame whose raster was skipped keeps no frame of its view: each image while its shadows' programs compile fills, cut; another view's maps stay kept", () => {
  const { image } = sunViews()
  settle(image, ['view1', ''])
  const images = [image('', 'skipped'), image('', 'skipped'), image('view1'), image(''), image('')]
  assert.deepEqual(images, [false, true, false, true, false])
})

/** The main view's image after `away` images of another view — a capture's faces, a pane drawn
 *  alone — that left its sun's maps unasked: whether it fills, whether the one after it does, and
 *  whether its sun's entry was made anew. */
function backAfter(away: number) {
  const { state, image } = sunViews()
  settle(image, [''])
  const sun = state.cache.entries.get(vsmCacheKey('sun', ''))
  for (let face = 0; face < away; face++) image('capture')
  const back = image('')
  return { back, next: image(''), anew: state.cache.entries.get(vsmCacheKey('sun', '')) !== sun }
}

test("a view's sun maps aged out while another view drew are made anew, every page from nothing: its next image fills, cut — the main view after a capture's faces, a mirror back from out of sight", () => {
  const age = VSM_DEFAULT_MAPS.shadows.shadowCacheMaxLightAgeSinceLastRequest
  assert.deepEqual(backAfter(age), { back: false, next: false, anew: false }, 'held: kept')
  assert.deepEqual(backAfter(age + 1), { back: true, next: false, anew: true }, 'aged out: a fill')
})

test("a sun's first-person clipmap made anew — a stand-in come into the scene — fills nothing: it keeps no page, drawn whole on every image, and its view stays kept", () => {
  const { state, image } = sunViews()
  settle(image, [''])
  state.maps = { ...VSM_DEFAULT_MAPS, firstPerson: { active: true } }
  const made = () => state.cache.entries.has(vsmCacheKey('sun', '', 1))
  assert.deepEqual([made(), image(''), made(), image('')], [false, false, true, false])
})

test("a view whose plan was dropped — its tables grown with their programs compiling — draws its sun's maps afresh: its next image fills, cut; another view's maps stay kept", () => {
  const { state, plan, image } = sunViews()
  settle(image, ['view1', ''])
  // As `planVsmFrame` drops a plan whose grown tables wait for their programs: never committed.
  plan('')
  state.cache.dropFrame()
  assert.deepEqual([image('view1'), image(''), image('')], [false, true, false])
})
