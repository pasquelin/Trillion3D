import { boxSphereOf } from './boxSphere.ts'
import type { HairShadowLight } from './shadowCasters.ts'

/** The planes of a view that holds x and z within 10 and y within 1 of the origin, facing in. */
export const VIEW = Float64Array.from([
  1, 0, 0, 10, -1, 0, 0, 10, 0, 1, 0, 1, 0, -1, 0, 1, 0, 0, 1, 10, 0, 0, -1, 10,
])
/** A groom one metre tall, five metres over the view. */
export const GROOM = boxSphereOf([-0.5, 5, -0.5, 0.5, 6, 0.5])

export const sunAlong = (direction: [number, number, number]): HairShadowLight => ({
  kind: 'directional',
  direction,
})
