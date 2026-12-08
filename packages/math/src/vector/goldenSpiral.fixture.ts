// The directions the tests spread over the sphere.
import { GOLDEN_ANGLE } from '../constants.ts'
import type { Vec3 } from './vectorTuple.ts'

/** `count` unit directions spread evenly over the whole sphere by the golden-angle (Fibonacci)
 *  spiral: the `k`-th at height `1 − (2k + 1) / count`, turned `k` golden angles about z. */
export const goldenSpiral = (count: number) =>
  Array.from({ length: count }, (_, k): Vec3 => {
    const z = 1 - (2 * (k + 0.5)) / count,
      r = Math.sqrt(1 - z * z),
      a = k * GOLDEN_ANGLE
    return [r * Math.cos(a), r * Math.sin(a), z]
  })
