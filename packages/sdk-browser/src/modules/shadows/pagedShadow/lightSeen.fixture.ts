// The shared view of the light-seen tests: a square 90° view at the origin, its seen planes, and
// the lamps placed in front of it.
import type { SceneLight } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import { perspectiveProjection } from '../../../../../math/src/projection/camera.ts'
import { pagedShadowSeenPlanes } from '../../../lighting/shadows/pagedShadow/seenLights.ts'

export const WIDTH = 1000,
  HEIGHT = 1000
// The eye at the origin looking down −Z, 90° vertical field, square: the side planes are the
// diagonals x = ±z, y = ±z.
export const view = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
export const projection = perspectiveProjection(new Float64Array(16), 90, 1, 0.1, 1)
export const planes = pagedShadowSeenPlanes(new Float64Array(24), view, projection, WIDTH, HEIGHT)
export const lamp = (position: [number, number, number], range: number): SceneLight => ({
  id: 'lamp',
  kind: 'point',
  position,
  range,
  color: [1, 1, 1],
  intensity: 1,
  castsShadow: true,
})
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
