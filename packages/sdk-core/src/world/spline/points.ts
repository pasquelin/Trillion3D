/** The checks of what a spline mesh is given, refused by name: its points and its ground's box. */
import type { SplinePoint } from './splineTypes.ts'

const finite = (values: readonly number[] | undefined, length: number) =>
  Array.isArray(values) && values.length === length && values.every(Number.isFinite)

/** `point`, checked, as a spline mesh keeps it: a frozen copy, so no later write of the page's own
 *  arrays moves the curve behind its back. `at` names it in a refusal. */
function keptPoint(point: SplinePoint, at: number): SplinePoint {
  const refuse = (what: string) => {
    throw new RangeError(`Point ${at} of a spline mesh ${what}`)
  }
  if (!finite(point?.position, 3)) refuse('needs a position of three finite numbers')
  const { tangent, width, roll } = point
  if (tangent !== undefined && !finite(tangent, 3))
    refuse('has a tangent that is not three finite numbers')
  if (width !== undefined && !(Number.isFinite(width) && width > 0))
    refuse('has a width that is not above 0')
  if (roll !== undefined && !Number.isFinite(roll)) refuse('has a roll that is not finite')
  const [x, y, z] = point.position
  return Object.freeze({
    position: Object.freeze([x, y, z] as const),
    ...(tangent && { tangent: Object.freeze([tangent[0], tangent[1], tangent[2]] as const) }),
    ...(width !== undefined && { width }),
    ...(roll !== undefined && { roll }),
  })
}

/** `points`, each checked and kept (`keptPoint`), in a frozen list. */
export function keptPoints(points: readonly SplinePoint[]): readonly SplinePoint[] {
  if (!Array.isArray(points)) throw new TypeError("A spline mesh's points are a list")
  return Object.freeze(points.map(keptPoint))
}

/** Whether the box `[min x, min z, max x, max z]` meets the one from `minX`, `minZ` to `maxX`,
 *  `maxZ`; a box not all finite numbers is refused. */
export function meets(box: Float64Array, minX: number, minZ: number, maxX: number, maxZ: number) {
  if (![minX, minZ, maxX, maxZ].every(Number.isFinite) || minX > maxX || minZ > maxZ)
    throw new RangeError('The region a ground changed in is four finite numbers, min before max')
  return box[0] <= maxX && box[2] >= minX && box[1] <= maxZ && box[3] >= minZ
}
