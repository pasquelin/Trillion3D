// A lamp whose light function the surface cache evaluates apart from the atlas joins the lights its
// masks are made for once its material is ready — its graph's compiler arrived —: the pages lit
// without it are lit again, the cache's light settling again from that image (`lightFunctionsUploaded`),
// so a still view is drawn till every page took it. Once: the images after it, the same lights
// marked, settle nothing again; the lamp leaving them settles it again too. So does a slot of the
// light functions' atlas the cache reads drawn with new content — its graph's compiler arrived —,
// once, whatever the clocks redraw (`lightFunctionContent`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { SUN } from '../../../../../sdk-core/src/scene/light/shadow/lightShadow.fixture.ts'
import type { SurfaceCacheSettings } from '../../../../../sdk-core/src/contracts/surfaceCacheOptions.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { createSurfaceLighting, settleImages, lightFunctionsUploaded } from './surfaceLighting.ts'
import type { ReadyLight } from './standaloneMask.ts'

/** Settings whose light settles over four images. */
const SETTINGS = {
  surfaceCacheRadiosity: false,
  surfaceCacheDirectLightingUpdateFactor: 4,
  surfaceCacheRadiosityUpdateFactor: 1,
  surfaceCacheRadiosityTemporalMaxFramesAccumulated: 1,
  surfaceCacheLightingUpdateSpeed: 1,
} as SurfaceCacheSettings

test('a lamp apart whose function became ready settles the cache’s light again, once; leaving, again', () => {
  const { device } = fakeDevice()
  const rt = { lights: { store: { count: 1 } } } as unknown as WebgpuPagesRuntime
  const lamp = {
    light: { slot: 0, light: SUN },
    kernel: {},
    mapped: false,
    bytes: 16,
    material: new ArrayBuffer(16),
  } as unknown as ReadyLight
  const state = createSurfaceLighting()
  const settled = settleImages(SETTINGS)
  assert.ok(settled > 1)
  state.settle = 0
  // The compiler on its way: the lamp is not ready, no light marked.
  let image = lightFunctionsUploaded(state, rt, device, SETTINGS, [])
  assert.deepEqual(
    [image.passes.length, state.settle],
    [0, 0],
    'nothing moved: the light stays settled',
  )
  // It arrived: the lamp's masks are made by its material, every page lit again.
  image = lightFunctionsUploaded(state, rt, device, SETTINGS, [lamp])
  assert.deepEqual(
    image.passes.map((pass) => pass.slot),
    [0],
    'its pages read its function',
  )
  assert.equal(state.settle, settled, 'the light settles again from that image')
  // The images after it, settled meanwhile: the same lamp marked moves nothing.
  state.settle = 0
  for (let at = 0; at < 3; at++) lightFunctionsUploaded(state, rt, device, SETTINGS, [lamp])
  assert.equal(state.settle, 0, 'once')
  lightFunctionsUploaded(state, rt, device, SETTINGS, [])
  assert.equal(state.settle, settled, 'the lamp leaving settles it again')
})

test('a slot of the atlas the cache reads drawn with new content settles the cache’s light again, once', () => {
  const { device } = fakeDevice()
  const atlas = { view: {}, drawnAnew: 0 }
  const rt = {
    context: { lightFunctionBounce: true },
    lights: { store: { count: 1 }, lightFunction: { active: true, atlas } },
  } as unknown as WebgpuPagesRuntime
  const state = createSurfaceLighting()
  const settled = settleImages(SETTINGS)
  lightFunctionsUploaded(state, rt, device, SETTINGS, [])
  assert.equal(state.settle, settled, 'the atlas read from this image on: settled from it')
  state.settle = 0
  // Images at rest, the slots redrawn for a clock or a detail alone: the content stands.
  for (let at = 0; at < 3; at++) lightFunctionsUploaded(state, rt, device, SETTINGS, [])
  assert.equal(state.settle, 0, 'nothing moved')
  // The compiler arrived: the lamp's slot drawn at last.
  atlas.drawnAnew++
  lightFunctionsUploaded(state, rt, device, SETTINGS, [])
  assert.equal(state.settle, settled, 'its pages lit again')
  state.settle = 0
  lightFunctionsUploaded(state, rt, device, SETTINGS, [])
  assert.equal(state.settle, 0, 'once')
})
