import { length2, length3 } from '../../../math/src/vector/vector.ts'
import { sphereFromBoundsBatch } from '../../../math/src/batch/culling.ts'
import { DEFAULT_CAMERA_FOV } from '../../../sdk-core/src/world/camera/camera.ts'
import { perspectiveSlope } from '../../../math/src/projection/camera.ts'

/** The length of the framing's offset direction `(0.85, 0.65, 1)`. */
const OFFSET_LENGTH = length3(0.85, 0.65, 1)

/** @internal The distance a sphere of `radius` fits whole from, in a view of vertical field `fov` (degrees) and
 *  shape `aspect`: the radius over the sine of the narrower half-angle, the vertical one or the
 *  horizontal one it gives — the sphere's silhouette touches that side. Of its slope `s`, that sine
 *  is `s / √(1 + s²)`. */
export function fittingDistance(radius: number, aspect: number, fov: number) {
  const slope = perspectiveSlope(fov) * Math.min(1, aspect)
  return (radius * length2(1, slope)) / slope
}

/** Perspective framing from a bounding-sphere radius, in a view of vertical field `fov` (degrees, a
 *  camera's own by default) and shape `aspect`: the eye at the distance the sphere fits whole from
 *  (`fittingDistance`). `near` scales with the asset; there is no absolute centimetre floor. */
export function framingFromBounds(radius: number, aspect: number, fov = DEFAULT_CAMERA_FOV) {
  if (!Number.isFinite(radius) || radius <= 0) throw new Error('Empty scene bounds')
  if (!Number.isFinite(aspect) || aspect <= 0) throw new Error('Invalid aspect')
  const scale = fittingDistance(radius, aspect, fov),
    near = radius / 10000,
    // Past the sphere's far side however narrow the field.
    far = Math.max(radius * 20, scale + radius * 2)
  return {
    near,
    far,
    offset: [
      (0.85 * scale) / OFFSET_LENGTH,
      (0.65 * scale) / OFFSET_LENGTH,
      (1 * scale) / OFFSET_LENGTH,
    ] as [number, number, number],
  }
}

/**
 * THE ONE FRAMING OF A BOX: the view of `flat` (min x, y, z, max x, y, z) for a picture of
 * `aspect` and a vertical field of `fov` degrees — target its centre, eye at the framing's offset
 * from it, along `direction` when one is given, at the same distance, the box's sphere whole in view. Its sphere is the core's (`sphereFromBoundsBatch`: midpoint and
 * half-diagonal). One empty-box rule: an empty box frames the unit box about the origin, written
 * into `flat` — the box the view frames.
 */
export function frameBounds(
  flat: Float64Array,
  aspect: number,
  fov: number,
  direction?: readonly [number, number, number],
) {
  const sphere = new Float64Array(4)
  sphereFromBoundsBatch(sphere, flat, 1)
  if (!(sphere[3] > 0)) {
    flat.set([-1, -1, -1, 1, 1, 1])
    sphereFromBoundsBatch(sphere, flat, 1)
  }
  const radius = sphere[3],
    framing = framingFromBounds(radius, aspect, fov),
    [ox, oy, oz] = framing.offset
  const along = direction ?? framing.offset,
    scale = length3(ox, oy, oz) / length3(along[0], along[1], along[2])
  const centre: [number, number, number] = [sphere[0], sphere[1], sphere[2]]
  return {
    centre,
    radius,
    near: framing.near,
    far: framing.far,
    position: [0, 1, 2].map((i) => centre[i] + along[i] * scale) as [number, number, number],
  }
}
