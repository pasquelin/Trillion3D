import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { transformAffinePoint, transformDirectionRow } from '../../../../math/src/vector/vector.ts'
import type { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { TRIANGLE_RAY_WORDS, triangleRay } from '../../../../math/src/geometry/rayTriangle.ts'

const inverse = new Float64Array(16)
/** The ray last taken into a frame (`rayInto`): its origin, and its direction as long as the
 *  world's unit one — its parameter the world's distance in a frame of no scale. */
export const origin = new Float64Array(3)
export const through = new Float64Array(3)
/** That ray made ready for the triangle test (`triangleRay`), once for every triangle of the frame. */
export const sighted = new Float64Array(TRIANGLE_RAY_WORDS)

/** The ray taken into the frame `matrix` places its guide in (`origin`, `through`, `sighted`): its
 *  parameter is the world ray's. */
export function rayInto(matrix: Float64Array, ray: Ray) {
  invertMatrix4(inverse, matrix)
  const { origin: o, direction: d } = ray
  transformAffinePoint(origin, inverse, o.x, o.y, o.z)
  for (let r = 0; r < 3; r++) through[r] = transformDirectionRow(inverse, r, d.x, d.y, d.z)
  triangleRay(origin, through, sighted)
}
