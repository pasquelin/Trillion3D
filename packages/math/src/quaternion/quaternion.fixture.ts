// The quaternions the tests sweep.
import { normalizeQuaternion } from './quaternion.ts'
import { haltonSpan } from '../sequence/sweep.fixture.ts'

/** The `i`-th Halton unit quaternion, from bases 2, 3, 5 and 7. */
export function haltonQuaternion(i: number) {
  const q = new Float64Array(4)
  for (let k = 0; k < 4; k++) q[k] = haltonSpan(i, [2, 3, 5, 7][k], -1, 1)
  return normalizeQuaternion(q)
}
