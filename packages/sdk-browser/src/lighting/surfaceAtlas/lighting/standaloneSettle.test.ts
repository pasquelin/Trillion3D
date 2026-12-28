// A lamp whose light pattern the surface atlas evaluates apart from the atlas joins the lights its
// masks are made for once its material is ready — its graph's compiler arrived —: the pages lit
// without it are lit again, the cache's light settling again from that image (`lightPatternsUploaded`),
// so a still view is drawn till every page took it. Once: the images after it, the same lights
// marked, settle nothing again; the lamp leaving them settles it again too. So does a slot of the
// light patterns' atlas the cache reads drawn with new content — its graph's compiler arrived —,
// once, whatever the clocks redraw (`lightPatternContent`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { SUN } from '../../../../../sdk-core/src/scene/light/shadow/lightShadow.fixture.ts'
import type { SurfaceAtlasSettings } from '../../../../../sdk-core/src/contracts/surfaceAtlasOptions.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import {
  createSurfaceLighting,
  settleImages,
  lightPatternsUploaded,
  settleRuns,
} from './surfaceLighting.ts'
import type { ReadyLight } from './standaloneMask.ts'

/** Settings whose light settles over four images. */
const SETTINGS = {
  surfaceAtlasRadiosity: false,
  surfaceAtlasDirectLightingUpdateFactor: 4,
  surfaceAtlasRadiosityUpdateFactor: 1,
  surfaceAtlasRadiosityTemporalMaxFramesAccumulated: 1,
  surfaceAtlasLightingUpdateSpeed: 1,
} as SurfaceAtlasSettings

test('a lamp apart whose function became ready settles the cache’s light again, once; leaving, again', () => {
  const { device } = fakeDevice()
  const rt = { lights: { store: { count: 1 } } } as unknown as WebgpuPagesRuntime
  const lamp = {
    light: { slot: 0, light: SUN },
    kernel: {},
    mapped: false,
    bytes: 16,
    material: new Uint8Array(16),
  } as unknown as ReadyLight
  const state = createSurfaceLighting()
  const settled = settleImages(SETTINGS)
  assert.ok(settled > 1)
  state.settle = 0
  // The compiler on its way: the lamp is not ready, no light marked.
  let image = lightPatternsUploaded(state, rt, device, SETTINGS, [])
  assert.deepEqual(
    [image.passes.length, state.settle],
    [0, 0],
    'nothing moved: the light stays settled',
  )
  // It arrived: the lamp's masks are made by its material, every page lit again.
  image = lightPatternsUploaded(state, rt, device, SETTINGS, [lamp])
  assert.deepEqual(
    image.passes.map((pass) => pass.slot),
    [0],
    'its pages read its function',
  )
  assert.equal(state.settle, settled, 'the light settles again from that image')
  // The images after it, settled meanwhile: the same lamp marked moves nothing.
  state.settle = 0
  for (let at = 0; at < 3; at++) lightPatternsUploaded(state, rt, device, SETTINGS, [lamp])
  assert.equal(state.settle, 0, 'once')
  lightPatternsUploaded(state, rt, device, SETTINGS, [])
  assert.equal(state.settle, settled, 'the lamp leaving settles it again')
})

/** A lamp whose pattern the atlas holds, read by the bounce, and the cache's lighting, never lit yet. */
function patterned() {
  const { device } = fakeDevice()
  const atlas = { view: {}, drawnAnew: 0 }
  const rt = {
    context: { lightPatternBounce: true },
    lights: { store: { count: 1 }, lightPattern: { active: true, atlas } },
  } as unknown as WebgpuPagesRuntime
  const state = createSurfaceLighting()
  const settled = settleImages(SETTINGS)
  return { device, atlas, rt, state, settled }
}

test('a slot of the atlas the cache reads drawn with new content settles the cache’s light again, once', () => {
  const { device, atlas, rt, state, settled } = patterned()
  lightPatternsUploaded(state, rt, device, SETTINGS, [])
  assert.equal(state.settle, settled, 'the atlas read from this image on: settled from it')
  state.settle = 0
  // Images at rest, the slots redrawn for a clock or a detail alone: the content stands.
  for (let at = 0; at < 3; at++) lightPatternsUploaded(state, rt, device, SETTINGS, [])
  assert.equal(state.settle, 0, 'nothing moved')
  // The compiler arrived: the lamp's slot drawn at last.
  atlas.drawnAnew++
  lightPatternsUploaded(state, rt, device, SETTINGS, [])
  assert.equal(state.settle, settled, 'its pages lit again')
  state.settle = 0
  lightPatternsUploaded(state, rt, device, SETTINGS, [])
  assert.equal(state.settle, 0, 'once')
})

// The probes close their series once each traced again, before the pages took the new light: its end opens them again
// (`restartOnLightChange`), the only word they have of a pattern the atlas does not hold (#1679).
test('a light pattern that arrives late, then a lamp that changes, each end the pages’ light once; one that changes at every image ends none before it stops', () => {
  const { device, atlas, rt, state, settled } = patterned()
  const images = (count: number, changes: boolean) => {
    for (let at = 0; at < count; at++) {
      if (changes) atlas.drawnAnew++
      lightPatternsUploaded(state, rt, device, SETTINGS, [])
      settleRuns(state, 1)
    }
    return state.lightSettled
  }
  images(2 * settled, false)
  const before = state.lightSettled
  assert.equal(images(1, true), before, 'still settling')
  assert.equal(images(2 * settled, false), before + 1, 'its end, once')
  assert.equal(images(5 * settled, true), before + 1, 'never at its end while it changes')
  assert.equal(images(5 * settled, false), before + 2, 'one end more, then none')
})
