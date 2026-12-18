// The shared view of the light-seen tests: a square 90° view at the origin, its seen planes, the
// lamps placed in front of it, and a frame state whose frames are planned from it (`framed`), which
// the map ids' tests plan on too.
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { IDENTITY_MATRIX4 } from '../../../../../math/src/matrix/matrix4.ts'
import { createPagedShadowResources } from '../../../lighting/shadows/pagedShadow/resources.ts'
import { createPagedShadowFrameState } from './frameState.ts'
import {
  commitPagedShadowMaps,
  finishPagedShadowMaps,
  markPagedShadowMapsRendered,
  planPagedShadowMaps,
} from './frameSetup.ts'
import type { SceneLight } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import { perspectiveProjection } from '../../../../../math/src/projection/camera.ts'
import { pagedShadowSeenPlanes } from '../../../lighting/shadows/pagedShadow/seenLights.ts'
import { pointLight } from '../../../../../sdk-core/src/scene/light/store.fixture.ts'

const WIDTH = 1000,
  HEIGHT = 1000
// The eye at the origin looking down −Z, 90° vertical field, square: the side planes are the
// diagonals x = ±z, y = ±z.
const view = IDENTITY_MATRIX4.slice()
export const projection = perspectiveProjection(new Float64Array(16), 90, 1, 0.1, 1)
export const planes = pagedShadowSeenPlanes(new Float64Array(24), view, projection, WIDTH, HEIGHT)
export const lamp = (position: [number, number, number], range: number) =>
  pointLight({ position, range, castsShadow: true })
export const lampAt = (
  kind: 'point' | 'rect' | 'spot',
  distance: number,
  range = 1,
): SceneLight => ({
  ...lamp([0, 0, -distance], range),
  ...(kind === 'point' ? {} : { kind }),
  ...(kind === 'rect' ? { direction: [0, 0, 1], right: [1, 0, 0], size: [1, 1] } : {}),
  ...(kind === 'spot' ? { direction: [0, 0, -1], outerConeAngle: 0.6 } : {}),
})

/** A frame state on a device of the tests, and its frame for the lights asked from the fixture's
 *  view: planned, committed, its maps rendered and finished. */
export function framed() {
  const { device } = fakeDevice({ limits: { maxStorageBufferBindingSize: 1 << 27 } })
  const res = createPagedShadowResources(device, {
    coverMode: 'suns',
    fullMapCapacity: 63,
    poolPages: 256,
  })
  const state = createPagedShadowFrameState(device, res)
  const camera = { view, projection, eye: [0, 0, 0], perspective: true }
  const viewport = { width: WIDTH, height: HEIGHT }
  const planned = (lights: Parameters<typeof planPagedShadowMaps>[1]) => {
    const frame = planPagedShadowMaps(state, lights, camera, viewport)
    commitPagedShadowMaps(state, frame)
    markPagedShadowMapsRendered(frame, frame.lights)
    finishPagedShadowMaps(state, frame)
    return frame
  }
  return { state, planned }
}
