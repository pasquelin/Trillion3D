import type { ParticlePool } from '../../../../sdk-core/src/modules/particles/particles.ts'
import { WorldClock } from '../../session/world/frames/worldClock.ts'
import { createParticleSet } from './emitterSet.ts'

/** A particle set on a world of no frames and a clock at zero, at max quality, with the pools it
 *  makes listed and `invalidate` heard on each image it asks; started, as a world's particles
 *  module starts with the world (`set` is the page's `world.particles`). */
export function particleSetOf(invalidate: () => unknown = () => {}) {
  const pools: ParticlePool[] = []
  const { handle, life } = createParticleSet(pools, {
    quality: { get: () => 'max' },
    clock: new WorldClock(() => 0),
    beforeFrame: () => () => {},
    onFrame: () => () => {},
    invalidate: () => void invalidate(),
    release() {},
  })
  life.start()
  return { pools, set: handle }
}
