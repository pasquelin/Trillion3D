import type { PagedShadowProjectionLight } from './projectionPass.ts'
import { IDENTITY_MATRIX4 } from '../../../../../../math/src/matrix/matrix4.ts'

/** The identity view under a perspective projection, one sun straight down and a point light on
 *  the view axis (`point`): what the projection pass tests encode their frames with. */
export const camera = {
  view: Array.from(IDENTITY_MATRIX4),
  projection: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, -1, 0, 0, 0.1, 0],
  perspective: true,
}
export const sun: PagedShadowProjectionLight = {
  type: 'directional',
  mapId: 0,
  direction: [0, -1, 0],
}
/** A point light of `radius` at depth `z` on the view axis, at the first local map. */
export const point = (z: number, radius = 2): PagedShadowProjectionLight => ({
  type: 'point',
  mapId: 8192,
  direction: [0, -1, 0],
  position: [0, 0, z],
  radius,
})
