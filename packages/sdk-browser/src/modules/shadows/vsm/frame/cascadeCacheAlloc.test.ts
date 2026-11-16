// A classic frame's cascades are mapped onto their sun's clipmap and their caches planned at each
// frame with nothing allocated (`applyCascades`): the settings, the view, its tangents and axis,
// the sun's cascade settings, each cascade's sphere, range and level, the light's frame and the
// drops are records written in place, the lanes walked by index, each level's ask of its cache
// entry one record (`VsmLevelAsk`) — still, and with the camera moving the cascades every frame.
// Measured as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first): an object made a frame weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { SceneLight } from '../../../../../../sdk-core/src/scene/light/contracts.ts'
import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { VsmCacheManager } from '../../../../lighting/shadows/vsm/cacheManager.ts'
import { createVsmClipmap } from '../../../../lighting/shadows/vsm/clipmap.ts'
import { mapsOf, PROJECTION, SUN, VIEW } from '../../../../lighting/shadows/vsm/clipmap.fixture.ts'
import type { VsmFramePlan } from '../../../../lighting/shadows/vsm/frameSetup.ts'
import { applyCascades } from './vsmCascadeCache.ts'

/** A sun's classic cascades over its clipmap, `caching` its caches, and a camera whose eye the frames move. */
function cascades(caching: boolean) {
  const maps = mapsOf({ shadowVirtualEnable: false, shadowCsmCaching: caching })
  const clipmap = createVsmClipmap(
    new VsmCacheManager(),
    { ...SUN, cascadeMaps: 4 },
    { view: VIEW, projection: PROJECTION, perspective: true, eye: [0, 0, 0] },
    { width: 1024, height: 1024 },
    maps,
  )
  const light = { id: 'sun', kind: 'directional', direction: SUN.direction } as SceneLight
  const rt = {
    lights: { store: { light: () => light }, mobility: { count: 0, words: new Uint32Array(0) } },
    layout: { selectionRoots: [] },
  } as unknown as WebgpuPagesRuntime
  const eye = new Float64Array(3)
  const cam = {
    projection: Float64Array.from(PROJECTION),
    world: Float64Array.from(VIEW),
    eye,
    near: 0.1,
    perspective: 1,
  } as unknown as EngineCamera
  const plan = {
    projected: [{ id: 'sun', clipmap, firstPerson: false, entry: clipmap.cacheEntry }],
  } as unknown as VsmFramePlan
  return { frame: () => applyCascades(rt, cam, plan, maps.shadows, 8192), eye }
}

test('a classic frame maps its cascades and plans their caches with nothing allocated, still or moving', () => {
  for (const caching of [false, true]) {
    const { frame, eye } = cascades(caching)
    frame()
    const still = grown(() => frame(), [applyCascades])
    assert.ok(still < SAMPLES, `still, caching ${caching}: ${still} bytes over ${SAMPLES} frames`)
    const moving = grown(
      (i) => {
        eye[0] = (i & 7) * 0.5
        frame()
      },
      [applyCascades],
    )
    assert.ok(
      moving < SAMPLES,
      `moving, caching ${caching}: ${moving} bytes over ${SAMPLES} frames`,
    )
  }
})
