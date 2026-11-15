import type { NumberSink } from '../matrix/matrix4.ts'

/**
 * Projections of a view looking down +z — a shadow map's light, whose depth grows ahead of it —
 * in the engine's REVERSED depth (`./camera.ts`): `near` projects to 1, `far` to 0. The camera's
 * own projections look down −z; these are their mirror, column-major as theirs. Their terms are
 * handed in a record the caller keeps and writes: a double handed to a call the optimiser leaves
 * in place is boxed, and the shadows write their projections at each frame.
 */

/** The terms of a square perspective down +z: its projection scale (`focalScale` of its half
 *  field) and the depths it lies between. */
export interface ForwardPerspective {
  scale: number
  near: number
  far: number
}

/** A perspective's terms as a record its caller keeps and writes again: an instance of its own
 *  shape. An object written `{ scale, … }` shares the shape of every object whose first field is
 *  `scale` — a view's holds its scale control there —, its `scale` then held as any value, and
 *  each number written into it boxed. */
export class ForwardPerspectiveTerms implements ForwardPerspective {
  scale = 0
  near = 0
  far = 0
}

/** The terms of an orthographic projection down +z: its half extents and its depth's scale and
 *  offset. */
export interface ForwardOrthographic {
  halfWidth: number
  halfHeight: number
  depthScale: number
  depthOffset: number
}

/** An orthographic projection's terms as a record its caller keeps and writes again, an instance
 *  of its own shape as `ForwardPerspectiveTerms` is: an object written `{ halfWidth, … }` shares
 *  the shape of every object whose first field is `halfWidth`, each number written into it boxed
 *  once one of them holds another kind of value there. */
export class ForwardOrthographicTerms implements ForwardOrthographic {
  halfWidth = 0
  halfHeight = 0
  depthScale = 0
  depthOffset = 0
}

/**
 * A square perspective down +z of the terms' projection scale `scale`, between their depths `near`
 * and `far`: clip `w = z`, depth `z_clip / w` falling from 1 at `near` to 0
 * at `far`. Into zeroed `out`: `out[0] = out[5] = scale`, `out[10] = near / (near − far)`,
 * `out[11] = 1`, `out[14] = (−far·near) / (near − far)`. A range of no thickness (`near === far`)
 * takes `out[10] = 0` and `out[14] = near`: every depth then projects to `near / z`, 1 on the plane.
 */
export function forwardPerspectiveProjection<T extends NumberSink>(
  out: T,
  { scale, near, far }: ForwardPerspective,
) {
  // All sixteen slots, in index order, zeros included: no zeroing pass written over again.
  out[0] = scale
  out[1] = 0
  out[2] = 0
  out[3] = 0
  out[4] = 0
  out[5] = scale
  out[6] = 0
  out[7] = 0
  out[8] = 0
  out[9] = 0
  out[10] = near === far ? 0 : near / (near - far)
  out[11] = 1
  out[12] = 0
  out[13] = 0
  out[14] = near === far ? near : (-far * near) / (near - far)
  out[15] = 0
  return out
}

/**
 * An orthographic projection down +z of the terms' half extents `halfWidth × halfHeight`, depth
 * `1 − (z + depthOffset) · depthScale`: 1 at `z = −depthOffset`, 0 one `1 / depthScale` further.
 * Into zeroed `out`: `out[0] = 1 / halfWidth` (1 for a zero half width), `out[5] = 1 / halfHeight`
 * likewise, `out[10] = −depthScale`, `out[14] = 1 − depthOffset · depthScale`, `out[15] = 1`.
 */
export function forwardOrthographicProjection<T extends NumberSink>(
  out: T,
  { halfWidth: hw, halfHeight: hh, depthScale, depthOffset }: ForwardOrthographic,
) {
  // All sixteen slots, in index order, zeros included: no zeroing pass written over again.
  out[0] = hw !== 0 ? 1 / hw : 1
  out[1] = 0
  out[2] = 0
  out[3] = 0
  out[4] = 0
  out[5] = hh !== 0 ? 1 / hh : 1
  out[6] = 0
  out[7] = 0
  out[8] = 0
  out[9] = 0
  out[10] = -depthScale
  out[11] = 0
  out[12] = 0
  out[13] = 0
  out[14] = 1 - depthOffset * depthScale
  out[15] = 1
  return out
}
