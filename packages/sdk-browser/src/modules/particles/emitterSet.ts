import {
  ParticleEmitter,
  type ParticleEmitterSpec,
  type ParticleEmitterUpdate,
} from '../../../../sdk-core/src/modules/particles/emitter.ts'
import type { ParticlePool } from '../../../../sdk-core/src/modules/particles/particles.ts'
import type { QualityLevel } from '../../../../sdk-core/src/runtime/qualityLevels.ts'
import type { BeforeFrameInfo } from '../../session/world/frames/frames.ts'
import type { WorldClock } from '../../session/world/frames/worldClock.ts'
import type { ParticlesLife } from '../../session/world/worldModules.ts'
import { families } from '../../session/host/families.ts'

/** The hooks of a world a pool is stepped by: its frame hooks and its request for a frame. */
interface PoolHooks {
  /** The world's quality, whose effects level a pool's rate spawns its share at. */
  quality: { get(group: 'effects'): QualityLevel }
  /** The world's clock, whose pause stands the pool's (`ParticlePool.held`). */
  clock: Pick<WorldClock, 'paused' | 'onChange'>
  beforeFrame(hook: (frame: BeforeFrameInfo) => void): () => void
  onFrame(hook: () => void): () => void
  invalidate(): void
}

/** The hooks of a world its particles are held by: a pool's (`PoolHooks`), and the release of what
 *  the session it draws in holds of them on the GPU. */
interface ParticleSetHooks extends PoolHooks {
  /** Gives back what the open session holds of the world's particles on the GPU — their pools'
   *  states, the arenas, the pipelines, the sort and the counts — and, where it held some, draws its
   *  next image without them; nothing where no session is open, nor where the world is going (its
   *  session's close gives them back). */
  release(): void
}

/** Steps `pool` on the GPU at every frame a world draws, its time advanced by the world's frames:
 *  the world's own loop draws on while the pool moves, a world its page leads at each `render()`.
 *  `pools` are the world's held pools. Returns the remover, which asks no frame. A `headless`
 *  world (`worldParts`) draws nothing: its pools step with its ticks, and the code that draws them
 *  is never fetched. */
function attachPool(
  pools: ParticlePool[],
  world: PoolHooks,
  pool: ParticlePool,
  headless: boolean,
) {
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
  }
}

/** An emitter the page made (`world.particles.add`): it spawns with the world's frames until
 *  `dispose()`. While the particles module is off it is declared alone: it takes every change, and
 *  starts from its beginning when the module is switched on again. */
export interface ParticleHandle {
  /** Changes what it spawns with, from the next particle on, and its pool's capacity, births an
   *  image and space, its live particles kept where they fit — never a frame without them —; a
   *  field left out stays, a refused patch changes nothing. */
  update(patch: ParticleEmitterUpdate): void
  /** Spawns `count` particles now, whatever the rate and `active` say. While the particles module
   *  is off, a `burst`, an `advance` or a `restart` is checked and dropped: its start begins the
   *  effect from 0. */
  burst(count: number): void
  /** Steps the effect `seconds` ahead at the next image, whatever `paused` says (Niagara's
   *  `AdvanceSimulation`): a warm-up, a seek forward, in steps of a fifteenth of a second. While
   *  the particles module is off, a `burst`, an `advance` or a `restart` is checked and dropped:
   *  its start begins the effect from 0. */
  advance(seconds: number): void
  /** Empties it and starts its clock again from 0, its `warmup` stepped again (Niagara's reset):
   *  with `advance`, a seek backward replays the same effect. While the particles module is off, a
   *  `burst`, an `advance` or a `restart` is checked and dropped: its start begins the effect
   *  from 0. */
  restart(): void
  /** Its live particles at the GPU's last count, read back a few images late (Niagara's GPU
   *  instance count): 0 until the first count lands, and while the particles module is off; a read
   *  keeping the counts coming. */
  readonly alive: number
  /** The times it was emptied, whoever emptied it: its `restart`, its pool woken from a cull to
   *  clear, the particles module started again. A sequence's particles track that sets its age
   *  (`ageUpdate: 'desiredAge'`) brings it back to the head's age after one it did not ask. */
  readonly restarts: number
  /** Stops it and gives its pool back; its live particles go with it. */
  dispose(): void
}

/** A world's particles as their declarations, their life and their handles share them: the held
 *  pools, the world's hooks, whether it is headless, the pools declared — in the order they came,
 *  each with the hooks it steps by —, each attached pool's remover, and whether the particles
 *  module runs. */
interface ParticleSet {
  readonly pools: ParticlePool[]
  readonly world: ParticleSetHooks
  readonly headless: boolean
  readonly declared: Map<ParticlePool, PoolHooks>
  readonly attached: Map<ParticlePool, () => void>
  running: boolean
}

/** Attaches `pool` of `set` to the world's frames by `hooks`, its remover kept. */
const attach = (set: ParticleSet, pool: ParticlePool, hooks: PoolHooks) =>
  void set.attached.set(pool, attachPool(set.pools, hooks, pool, set.headless))

/** Declares `pool` in `set`, attached at once while the module runs; returns the remover. A pool
 *  is declared once. Its frames are asked through `invalidate`, the set's own by default; the
 *  measurement's pools ask through the world's, which notes why (`attachParticles`). */
function declareIn(set: ParticleSet, pool: ParticlePool, invalidate: () => void) {
  const { declared, attached, world } = set
  if (declared.has(pool)) throw new Error('PARTICLES_ATTACH: attached already')
  const hooks = invalidate === world.invalidate ? world : { ...world, invalidate }
  declared.set(pool, hooks)
  if (set.running) attach(set, pool, hooks)
  return () => {
    if (!declared.delete(pool)) return
    const detach = attached.get(pool)
    if (!detach) return
    attached.delete(pool)
    detach()
    hooks.invalidate() // the next image gives the pool's buffers back
  }
}

/** The life of `set`, which the particles module starts and stops: its start attaches the declared
 *  pools in their order, each as if made then; its stop detaches them all and gives back what the
 *  GPU holds of them; a session opened while it is off gives back what that session's preparation
 *  made of them before the stop, which found no session to give it back through. */
function lifeOf(set: ParticleSet): ParticlesLife {
  const { declared, attached, world } = set
  return {
    start() {
      if (set.running) return
      set.running = true
      for (const [pool, hooks] of declared) {
        // As if made now: emptied, its clock at 0, its warm-up asked, no count of before.
        pool.restart()
        pool.alive = 0
        attach(set, pool, hooks)
      }
    },
    stop() {
      if (!set.running) return
      set.running = false
      for (const detach of attached.values()) detach()
      attached.clear()
      world.release()
    },
    opened() {
      if (!set.running) world.release()
    },
  }
}

/** The page's handle of `emitter`, declared in `set`, `forget` its remover. */
function emitterHandle(
  set: ParticleSet,
  emitter: ParticleEmitter,
  forget: () => void,
): ParticleHandle {
  const { world } = set
  // Off, nothing is drawn: no frame is asked, and none opens a session.
  const changed = () => set.running && world.invalidate()
  return {
    update: (patch) => (emitter.update(patch), changed()),
    burst: (count) => (emitter.burst(count), changed()),
    advance: (seconds) => (emitter.advance(seconds), changed()),
    restart: () => (emitter.pool.restart(), changed()),
    get alive() {
      const { pool } = emitter
      pool.counted = true
      return set.running ? pool.alive : 0
    },
    get restarts() {
      return emitter.pool.restarts
    },
    // Once: the remover forgets the pool.
    dispose: forget,
  }
}

/**
 * The world's particles: `handle.add` makes an emitter and declares its pool, `declare` a pool of
 * its own (the measurement's); the declared pools step with the world's frames while the particles
 * module runs (`life`), attached in the order they came — the order a draw ties on —, and are held
 * declared while it is off: no pool attached, no hook, no code fetched, nothing on the GPU. Its
 * start attaches them again, each started from its beginning as if made then; its stop detaches
 * them all and gives back what the GPU holds of them — while it runs, the last pool let go keeps
 * the step's pipelines for the next. The pools attached are the world's held pools
 * (`switches.held`); a `headless` world's draw nothing (`attachPool`).
 */
export function createParticleSet(
  pools: ParticlePool[],
  world: ParticleSetHooks,
  headless = false,
) {
  const set: ParticleSet = {
    ...{ pools, world, headless },
    declared: new Map(),
    attached: new Map(),
    running: false,
  }
  /** Declares `pool`; returns the remover (`declareIn`). */
  const declare = (pool: ParticlePool, invalidate = world.invalidate) =>
    declareIn(set, pool, invalidate)
  const handle = {
    /** Makes an emitter over a pool of `spec.capacity` particles, spawning at `spec.rate` a second
     *  and by `burst`; every field, the pool's capacity, emission and space among them, changes
     *  while it lives (`update`). Checked at once, the particles module on or off. */
    add(spec: ParticleEmitterSpec): ParticleHandle {
      const emitter = new ParticleEmitter(spec)
      return emitterHandle(set, emitter, declare(emitter.pool))
    },
  }
  return { handle, declare, life: lifeOf(set) }
}
