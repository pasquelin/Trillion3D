// The directions the tests spread over the sphere.
import { GOLDEN_ANGLE } from '../constants.ts'
import type { Vec3 } from './vectorTuple.ts'

/** The point of the unit sphere at height `z` (−1 to 1), turned `angle` radians about z from +x:
 *  `[r cos angle, r sin angle, z]`, `r = √(1 − z²)`. */
export const sphereAt = (z: number, angle: number): Vec3 => {
  const r = Math.sqrt(1 - z * z)
  return [r * Math.cos(angle), r * Math.sin(angle), z]
}

/** `count` unit directions spread evenly over the whole sphere by the golden-angle (Fibonacci)
 *  spiral: the `k`-th at height `1 − (2k + 1) / count`, turned `k` golden angles about z. */
export const goldenSpiral = (count: number) =>
  Array.from({ length: count }, (_, k) => sphereAt(1 - (2 * (k + 0.5)) / count, k * GOLDEN_ANGLE))
