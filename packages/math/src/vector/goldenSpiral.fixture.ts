// The directions the tests spread over the sphere.
import { GOLDEN_ANGLE } from '../constants.ts'
import type { Vec3 } from './vectorTuple.ts'
import { writeSpherePoint } from './spherical.ts'

/** The point of the unit sphere at height `z` (−1 to 1), turned `angle` radians about z from +x
 *  (`writeSpherePoint`), as a new tuple. */
export const sphereAt = (z: number, angle: number): Vec3 => {
  const point: Vec3 = [0, 0, 0]
  writeSpherePoint(point, 0, z, angle)
  return point
}

/** `count` unit directions spread evenly over the whole sphere by the golden-angle (Fibonacci)
 *  spiral: the `k`-th at height `1 − (2k + 1) / count`, turned `k` golden angles about z. */
export const goldenSpiral = (count: number) =>
  Array.from({ length: count }, (_, k) => sphereAt(1 - (2 * (k + 0.5)) / count, k * GOLDEN_ANGLE))
