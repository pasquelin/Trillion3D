import {
  ParticleEmitter,
  type ParticleEmitterSpec,
  type ParticleEmitterUpdate,
} from '../../../../sdk-core/src/modules/particles/emitter.ts'
import type { ParticlePool } from '../../../../sdk-core/src/modules/particles/particles.ts'
import { attachPool, type PoolHooks } from '../../session/world/session.ts'

/** An emitter the page made (`world.particles.add`): it spawns with the world's frames until
 *  `dispose()`. */
export interface ParticleHandle {
  /** Changes what it spawns with, from the next particle on, and its pool's capacity, births an
   *  image and space, its live particles kept where they fit — never a frame without them —; a
   *  field left out stays, a refused patch changes nothing. */
  update(patch: ParticleEmitterUpdate): void
  /** Spawns `count` particles now, whatever the rate and `active` say. */
  burst(count: number): void
  /** Steps the effect `seconds` ahead at the next image, whatever `paused` says (Niagara's
   *  `AdvanceSimulation`): a warm-up, a seek forward, in steps of a fifteenth of a second. */
  advance(seconds: number): void
  /** Empties it and starts its clock again from 0, its `warmup` stepped again (Niagara's reset):
   *  with `advance`, a seek backward replays the same effect. */
  restart(): void
  /** Its live particles at the GPU's last count, read back a few images late (Niagara's GPU
   *  instance count): 0 until the first count lands, a read keeping the counts coming. */
  readonly alive: number
  /** Stops it and gives its pool back; its live particles go with it. */
  dispose(): void
}

/** The world's particles: `add` makes an emitter and its pool, spawning and stepping with the
 *  world's frames. The pools are the world's held pools (`switches.held`); a `headless` world's
 *  draw nothing (`attachPool`). */
export function createParticleSet(pools: ParticlePool[], world: PoolHooks, headless = false) {
  return {
    /** Makes an emitter over a pool of `spec.capacity` particles, spawning at `spec.rate` a second
     *  and by `burst`; every field, the pool's capacity, emission and space among them, changes
     *  while it lives (`update`). */
    add(spec: ParticleEmitterSpec): ParticleHandle {
      const emitter = new ParticleEmitter(spec)
      const detach = attachPool(pools, world, emitter.pool, headless)
      const changed = () => world.invalidate()
      return {
        update: (patch) => (emitter.update(patch), changed()),
        burst: (count) => (emitter.burst(count), changed()),
        advance: (seconds) => (emitter.advance(seconds), changed()),
        restart: () => (emitter.pool.restart(), changed()),
        get alive() {
          const { pool } = emitter
          pool.counted = true
          return pool.alive
        },
        // Once: the remover forgets the pool.
        dispose: detach,
      }
    },
  }
}
