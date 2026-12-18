// The exact signed distance to a box the distance field tests hold a field against.
import { maxOf } from '../sequence/lists.ts'

/** The signed distance from `p` to the box of half sides `half` about `centre`: positive outside,
 *  the distance past the faces; negative inside, the depth under the nearest face. */
export function signedBoxDistance(
  p: ArrayLike<number>,
  centre: ArrayLike<number>,
  half: ArrayLike<number>,
) {
  const q = [0, 1, 2].map((k) => Math.abs(p[k] - centre[k]) - half[k])
  return Math.hypot(...q.map((c) => Math.max(c, 0))) + Math.min(maxOf(q), 0)
}
