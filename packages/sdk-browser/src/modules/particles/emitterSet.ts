import {
  ParticleEmitter,
  type ParticleEmitterSpec,
  type ParticleEmitterUpdate,
} from '../../../../sdk-core/src/modules/particles/emitter.ts'
import type { ParticlePool } from '../../../../sdk-core/src/modules/particles/particles.ts'
import type { QualityLevel } from '../../../../sdk-core/src/runtime/qualityLevels.ts'
import type { BeforeFrameInfo } from '../../session/world/frames/frames.ts'
import type { WorldClock } from '../../session/world/frames/worldClock.ts'
import { families } from '../../session/host/families.ts'

/** The hooks of a world a pool is stepped by: its frame hooks and its request for a frame. */
export interface PoolHooks {
  /** The world's quality, whose effects level a pool's rate spawns its share at. */
  quality: { get(group: 'effects'): QualityLevel }
  /** The world's clock, whose pause stands the pool's (`ParticlePool.held`). */
  clock: Pick<WorldClock, 'paused' | 'onChange'>
  beforeFrame(hook: (frame: BeforeFrameInfo) => void): () => void
  onFrame(hook: () => void): () => void
  invalidate(): void
}

/** Steps `pool` on the GPU at every frame a world draws, its time advanced by the world's frames:
 *  the world's own loop draws on while the pool moves, a world its page leads at each `render()`.
 *  `pools` are the world's held pools. Returns the remover. A pool is attached once. A `headless`
 *  world (`worldParts`) draws nothing: its pools step with its ticks, and the code that draws them
 *  is never fetched. */
export function attachPool(
  pools: ParticlePool[],
  world: PoolHooks,
  pool: ParticlePool,
  headless: boolean,
) {
  if (pools.includes(pool)) throw new Error('PARTICLES_ATTACH: attached already')
  pools.push(pool)
  // Started now: the next frame, which draws the pool, waits for it.
  if (!headless) families.particles.get()
  const { clock } = world
  pool.held = clock.paused
  const stops = [
    // Paused or resumed, the world's clock stands the pool's or starts it again: no frame pays it.
    clock.onChange(() => void (pool.held = clock.paused)),
    world.beforeFrame(({ delta }) => {
      // Read only where the pool spawns a share of its rate by it.
      if (pool.spawn.qualityShare) pool.effects = world.quality.get('effects')
      pool.advance(delta)
    }),
    world.onFrame(() => pool.moving && world.invalidate()), // after every hook's emission
  ]
  world.invalidate()
  return () => {
    for (const stop of stops) stop()
    const at = pools.indexOf(pool)
    if (at >= 0) pools.splice(at, 1)
    world.invalidate() // the next image gives the pool's buffers back
  }
}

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
