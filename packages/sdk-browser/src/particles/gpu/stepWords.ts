import type { ParticlePool, ParticleStep } from '../../../../sdk-core/src/fluids/particles.ts'
import { rotateByQuaternion } from '../../../../math/src/quaternion/quaternion.ts'
import { STEP } from './stepLayout.ts'
import { CURL_PERIOD } from './forcesWgsl.ts'

const at = STEP.at
const turned = new Float64Array(3),
  back = new Float64Array(4)
const UNTURNED = [0, 0, 0, 1] as const,
  EAST = [1, 0, 0] as const

/** The step uniform, the WGSL `Step` (`stepLayout.ts`). Made once; `write` rewrites it for one
 *  pool's step, nothing allocated: the ring's births and the time; for a world-space pool, where
 *  the emitter stood and stands from the pool's anchor, its turn, the share of its velocity a
 *  newborn takes, the acceleration and the wind as they are; for a local-space pool, the emitter at
 *  zero, unturned, inheriting nothing, the acceleration and the wind turned into its frame; and the
 *  curl noise's drift by the pool's clock, in lattice cells, wrapped by the lattice's period. */
export function createStepWords() {
  const buffer = new ArrayBuffer(STEP.words * 4),
    floats = new Float32Array(buffer),
    uints = new Uint32Array(buffer)
  /** Writes the world vector `v` at word `to`, turned into a local pool's frame. */
  const vector = (pool: ParticlePool, v: readonly number[], to: number) => {
    const q = pool.orientation
    back.set(q)
    for (let c = 0; c < 3; c++) back[c] = -q[c]
    if (pool.space === 'local') rotateByQuaternion(turned, back, v[0], v[1], v[2])
    else turned.set(v)
    floats.set(turned, to)
  }
  const write = (pool: ParticlePool, step: Readonly<ParticleStep>, groups: number) => {
    const { origin, anchor, spawn } = pool,
      world = pool.space === 'world'
    vector(pool, spawn.acceleration, at.acceleration)
    floats[at.dt] = step.dt
    uints[at.first] = step.first
    uints[at.count] = step.count
    uints[at.capacity] = pool.capacity
    uints[at.groups] = groups
    uints[at.born] = step.born >>> 0
    uints[at.seed] = pool.seed
    const share = world && step.dt > 0 ? (spawn.inheritVelocity ?? 0) / step.dt : 0
    for (let c = 0; c < 3; c++) {
      floats[at.stood + c] = world ? step.from[c] - anchor[c] : 0
      floats[at.stands + c] = world ? origin[c] - anchor[c] : 0
      floats[at.inherit + c] = (origin[c] - step.from[c]) * share
      const drift =
        (spawn.curlNoise?.pan?.[c] ?? 0) * pool.clock * (spawn.curlNoise?.frequency ?? 1)
      floats[at.pan + c] = drift - Math.floor(drift / CURL_PERIOD) * CURL_PERIOD
    }
    floats.set(world ? pool.orientation : UNTURNED, at.orientation)
    vector(pool, spawn.wind?.velocity ?? EAST, at.wind)
  }
  return { buffer, write }
}
