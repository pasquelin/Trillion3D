/**
 * The engine's particle pool, spawned and stepped on the GPU (`sdk-browser/src/particles/`): a
 * fixed capacity, a ring where each birth takes the oldest slot. The processor counts births and
 * time, never a particle: the GPU draws each newborn from the emitter's modules
 * (`./particleModules.ts`) by a hash of its birth number and the seed, so one seed and one clock
 * give one effect. Nothing is compacted or read back: a particle past its lifetime is dead, and
 * the GPU skips it. A world-space pool's positions are from its anchor, the emitter's place when it
 * was made — ten kilometres out a particle still moves by a fraction of a millimetre, which 32-bit
 * world floats round away —; a local-space pool's from the emitter's place and turn now, so its
 * particles move with it. The step never reads the origin; drawing adds it back.
 */
import type { TranslucencyPass } from '../world/constants/index.ts'
import type { ParticleSpawn } from './emitter.ts'

/** Floats of one particle as the GPU keeps it: position then age, velocity then lifetime, half
 *  width, half height, rotation and spin at birth, colour and opacity at birth. */
export const PARTICLE_FLOATS = 16
/** The largest pool the ring's 32-bit slot arithmetic holds; the device bounds it below that, by
 *  the storage buffer its state takes (the renderer refuses a pool past it, `PARTICLE_CAPACITY`). */
const MAX_CAPACITY = 2 ** 31
/** The longest step an image takes, seconds: a stalled tab does not fling its particles away. */
const MAX_STEP = 1 / 15

/** How particles blend: `additive` light in any order (fire), `premultiplied` cover (smoke). */
export const PARTICLE_BLENDS = ['additive', 'premultiplied'] as const
/** How a pool's particles blend (`ParticleSpawn.blend`), one of `PARTICLE_BLENDS`. */
export type ParticleBlend = (typeof PARTICLE_BLENDS)[number]

/** How a pool is made; fixed for its life. */
export interface ParticlePoolSpec {
  /** Particles the pool holds, as many as the device's storage buffers hold; births past it
   *  overwrite the oldest. */
  capacity: number
  /** Births one image may take: as many as the pool holds by default, 1 to `capacity`; a stalled
   *  frame's rate past it is dropped (`dropped`). */
  emitPerFrame?: number
  /** Where the particles live: `world`, left where they were born when the emitter moves; `local`,
   *  carried with the emitter's place and turn. @defaultValue "world" */
  space?: 'world' | 'local'
}

/** One image's step: `count` births land from ring slot `first`, the first of them birth number
 *  `born`, then live ones move `dt` s; `from` is where the emitter stood at the step before. */
export type ParticleStep = {
  first: number
  count: number
  dt: number
  born: number
  readonly from: Float64Array
}

export class ParticlePool {
  readonly capacity: number
  readonly emitPerFrame: number
  readonly space: 'world' | 'local'
  /** The emitter's place when the pool was made, in double precision: a world-space pool's
   *  positions are from it. */
  readonly anchor: Float64Array
  /** The emitter's place now and its turn, a unit quaternion `x, y, z, w` (`setPlace`). */
  readonly origin: Float64Array
  readonly orientation = Float64Array.of(0, 0, 0, 1)
  /** What its particles are born with and moved by, as the emitter resolved it (`ParticleEmitter`):
   *  `revision` counts its changes, which the renderer reads its words again at. */
  spawn: ResolvedSpawn
  revision = 0
  /** The seed every draw of a newborn hashes with its birth number. */
  seed = 1
  /** Births taken since creation, those refused — the image's births full, or the pool `refused`
   *  by a renderer that cannot step it, which it then no longer asks frames for. */
  emitted = 0
  dropped = 0
  refused = false
  /** Seconds the pool has stepped since creation: the drift of a field that moves with time. */
  clock = 0
  private readonly step: ParticleStep = {
    first: 0,
    count: 0,
    dt: 0,
    born: 0,
    from: new Float64Array(3),
  }
  private readonly last = new Float64Array(3)
  private cursor = 0
  private staged = 0
  private pending = 0
  /** Seconds the longest-lived particle may have, one step over: the GPU's 32-bit age lags. */
  private liveFor = 0

  constructor(spec: ParticlePoolSpec, spawn: ResolvedSpawn) {
    const { capacity, emitPerFrame = capacity, space = 'world' } = spec
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > MAX_CAPACITY)
      throw new Error(`PARTICLE_CAPACITY: a pool holds 1 to ${MAX_CAPACITY} particles`)
    if (!Number.isInteger(emitPerFrame) || emitPerFrame < 1 || emitPerFrame > capacity)
      throw new Error('PARTICLE_EMISSION: a pool takes 1 to `capacity` births a frame')
    if (space !== 'world' && space !== 'local')
      throw new Error("PARTICLE_SPACE: a pool's particles live in 'world' or 'local' space")
    this.capacity = capacity
    this.emitPerFrame = emitPerFrame
    this.space = space
    this.spawn = spawn
    this.origin = Float64Array.from(spawn.origin)
    this.anchor = Float64Array.from(spawn.origin)
    this.last.set(this.origin)
    this.orientation.set(spawn.orientation)
  }

  /** Takes the emitter's spawn as resolved anew: its place and turn, and every module. */
  respawn(spawn: ResolvedSpawn) {
    this.spawn = spawn
    this.origin.set(spawn.origin)
    this.orientation.set(spawn.orientation)
    this.revision++
  }

  /** Moves the emitter to `origin` and turns it to `orientation`, each where given: a world-space
   *  pool's next births spread from where it stood, a local-space pool's particles go with it. */
  place(origin?: ArrayLike<number>, orientation?: ArrayLike<number>) {
    if (origin) this.origin.set(origin)
    if (orientation) this.orientation.set(orientation)
  }

  /** Asks `count` births at the next image, as many as its births have room for; returns those
   *  taken, the rest counted in `dropped`. */
  birth(count: number) {
    const taken = this.refused ? 0 : Math.min(count, this.emitPerFrame - this.staged)
    this.dropped += count - taken
    if (taken <= 0) return 0
    this.staged += taken
    this.emitted += taken
    this.liveFor = Math.max(this.liveFor, this.spawn.lifetimeMost + MAX_STEP)
    return taken
  }

  /** Whether the next step changes anything: a birth asked, or a particle still alive. An idle
   *  pool neither dispatches nor keeps the image from being held. */
  get moving() {
    return !this.refused && (this.staged > 0 || this.liveFor > 0)
  }

  /** Adds `seconds` to the time the next image steps; an idle pool lets them pass untaken, so
   *  a held image's time never flings the next newborn particles. */
  advance(seconds: number) {
    if (this.moving) this.pending += seconds
  }

  /** The step of the image being encoded, always the same object: the births take the ring's next
   *  slots, the time advanced since the last step, clamped, is consumed, and the place the emitter
   *  stood at is the one it moves from; an idle pool's step takes no time. */
  flush(): Readonly<ParticleStep> {
    const step = this.step
    step.first = this.cursor
    step.count = this.staged
    step.born = this.emitted - this.staged
    step.dt = Math.min(this.pending, MAX_STEP)
    step.from.set(this.last)
    this.last.set(this.origin)
    this.liveFor -= step.dt
    this.clock += step.dt
    this.cursor = (this.cursor + this.staged) % this.capacity
    this.staged = 0
    this.pending = 0
    return step
  }
}

/** The emitter's spawn (`ParticleSpawn`) with what the pool and the renderer read at every image
 *  resolved: its place, its turn, its acceleration, its blend, its softness, its pass, and the
 *  longest a particle lives. */
export interface ResolvedSpawn extends Readonly<ParticleSpawn> {
  readonly origin: readonly [number, number, number]
  readonly orientation: readonly [number, number, number, number]
  readonly acceleration: readonly [number, number, number]
  readonly blend: ParticleBlend
  readonly softness: number
  readonly translucencyPass: TranslucencyPass
  readonly lifetimeMost: number
}
