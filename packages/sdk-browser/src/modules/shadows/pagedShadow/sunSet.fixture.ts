// The shadows' set the tests of a view's maps plan on: a sun, a spot that is not distant, the maps'
// frame state on the kit's fake device and a camera over the ground.
import type { SceneLight } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import { lightRecordOf } from '../../../../../sdk-core/src/scene/light/lightRecord.ts'
import { perspectiveProjection } from '../../../../../math/src/projection/camera.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createPagedShadowResources } from '../../../lighting/shadows/pagedShadow/resources.ts'
import { createPagedShadowFrameState } from './frameState.ts'

/** A sun, shadowing: kept as the light store keeps it, in the one shape of every light
 *  (`lightRecordOf`), as each light below. */
export const SUN: SceneLight = lightRecordOf({
  ...{ id: 'sun', kind: 'directional', direction: [0, -1, 0.2], color: [1, 1, 1] },
  ...{ intensity: 1, castsShadow: true },
})
/** A spot above the ground ahead of the camera, shadowing, near enough not to be distant. */
export const SPOT: SceneLight = lightRecordOf({
  ...{ id: 'spot', kind: 'spot', position: [0, 3, -4], direction: [0, -1, 0], range: 10 },
  ...{ outerConeAngle: 0.6, innerConeAngle: 0.2, color: [1, 1, 1] },
  ...{ intensity: 1, castsShadow: true },
})

/** A sun's set on the kit's fake device, the shadow cache on unless `cacheEnabled` is false: its
 *  frame state, and the camera its views are planned from. */
export function sunSet(cacheEnabled?: boolean) {
  const { device } = fakeDevice({
    limits: { maxStorageBufferBindingSize: 1 << 27, maxBufferSize: 1 << 27 },
  })
  const res = createPagedShadowResources(device, {
    coverMode: 'suns',
    fullMapCapacity: 127,
    sunMapCapacity: 35,
    poolPages: 256,
    cacheEnabled,
  })
  const camera = {
    ...{ view: new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -2, 0, 1]) },
    ...{ projection: perspectiveProjection(new Float64Array(16), 60, 4 / 3, 0.1, 1) },
    ...{ eye: [0, 2, 0], perspective: true },
  }
  return { state: createPagedShadowFrameState(device, res), camera }
}
