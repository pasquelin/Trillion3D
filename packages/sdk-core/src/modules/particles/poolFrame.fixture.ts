// Where a pool's particles stand, for the tests of its reshape and its GPU reframe.
import { addVector3 } from '../../../../math/src/vector/vector.ts'
import { rotateByQuaternion } from '../../../../math/src/quaternion/quaternion.ts'
import type { ParticlePool } from './particles.ts'

/** Where `p`, a point of `pool`'s frame, stands in the world: from its anchor in world space, in
 *  its emitter's frame (turned, then carried to its origin) in local space. */
export function worldOf(pool: ParticlePool, p: ArrayLike<number>): number[] {
  if (pool.space === 'world') return addVector3([0, 0, 0], p, pool.anchor)
  const turned = rotateByQuaternion(new Float64Array(3), pool.orientation, p[0], p[1], p[2])
  return addVector3([0, 0, 0], turned, pool.origin)
}
