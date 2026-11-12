/**
 * The engine's particle pool, spawned and stepped on the GPU (`sdk-browser/src/particles/`): a
 * capacity, a ring where each birth takes the oldest slot, reshaped while it lives (`reshape`). The
 * processor counts what the page asks — bursts, the world's time, time asked ahead (`ahead`), a
 * restart —, never a particle: the renderer turns them into steps, the rate's births among them
 * (`particles/gpu/poolStep.ts`), and the GPU draws each newborn from the emitter's modules
 * (`./particleModules.ts`) by a hash of its birth number and the seed, so one seed and one clock
 * give one effect. Nothing is compacted: a particle past its lifetime is dead, and the GPU skips
 * it. A world-space pool's positions are from its anchor, the emitter's place when it was made or
 * last turned to world space — ten kilometres out a particle still moves by a fraction of a
 * millimetre, which 32-bit world floats round away —; a local-space pool's from the emitter's place
 * and turn now, so its particles move with it. The step never reads the origin; drawing adds it
 * back.
 */
import type { TranslucencyPass } from '../world/constants/index.ts'
import type { QualityLevel } from '../runtime/qualityLevels.ts'
import type { ParticleSpawn } from './emitter.ts'
import { readPlace } from './particleChecks.ts'
import { stillFrame, switchFrame, type ParticleSpace, type PoolShape } from './poolShape.ts'

/** Floats of one particle as the GPU keeps it: position then age, velocity then lifetime, half
 *  width, half height, rotation and spin at birth, colour and opacity at birth. */
export const PARTICLE_FLOATS = 16
/** The longest step the GPU takes, seconds — an image's, a stalled tab's included, and each of the
 *  steps time asked ahead is cut into (Niagara's warm-up tick, a fifteenth): a particle is never
 *  flung away. */
export const MAX_STEP = 1 / 15

/** How particles blend: `additive` light in any order (fire), `premultiplied` cover (smoke). */
export const PARTICLE_BLENDS = ['additive', 'premultiplied'] as const
/** How a pool's particles blend (`ParticleSpawn.blend`), one of `PARTICLE_BLENDS`. */
export type ParticleBlend = (typeof PARTICLE_BLENDS)[number]

export class ParticlePool {
  /** Its shape (`ParticlePoolSpec`), as the page last set it (`reshape`): the renderer brings the
   *  pool's buffers to it at its next image. */
  capacity = 0
  emitPerFrame = 0
  space: ParticleSpace
  /** The emitter's place when the pool was made, or last turned to world space, in double
   *  precision: a world-space pool's positions are from it. */
  readonly anchor: Float64Array
  /** The emitter's place now and its turn, a unit quaternion `x, y, z, w` (`place`). */
  readonly origin = new Float64Array(3)
  readonly orientation = Float64Array.of(0, 0, 0, 1)
  /** Where the emitter stood at the world's previous frame, and the effect's seconds since (the
   *  world's, times `timeScale`): a world-space pool's births of an image spread from there to
   *  where it stands, and take their share of its velocity over them (`inheritVelocity`). Kept at
   *  every frame, whether the pool steps or not (`advance`): a move between two frames — the page's
   *  before the world's frame, or while the world idles — is a jump, spreading nothing and lending
   *  no velocity; one in a frame's hook is the emitter's motion. */
  readonly stood: Float64Array
  span = 0
  /** What its particles are born with and moved by, as the emitter resolved it (`ParticleEmitter`):
   *  `revision` counts its changes of what the pool's words on the GPU hold, which the renderer
   *  writes them again at; the rest it reads at every image. */
  spawn: ResolvedSpawn
  revision = 0
  /** The seed every draw of a newborn hashes with its birth number. */
  seed = 1
  /** Births taken since creation, those refused — the image's births full, or the pool `refused`
   *  by a renderer that cannot step it, which it then no longer asks frames for. */
  emitted = 0
  dropped = 0
  refused = false
  /** Births asked and not stepped yet — the page's bursts and the rate's —, the world's seconds the
   *  next step takes, and those the longest-lived particle may have left, one step over: the GPU's
   *  32-bit age lags. The renderer takes them as it steps (`particles/gpu/poolStep.ts`). */
  staged = 0
  pending = 0
  liveFor = 0
  /** Seconds of the effect asked ahead of the next image, stepped then whatever `paused` says: its
   *  `warmup` at creation and at each `restart`, and each `ParticleHandle.advance`. A number from
   *  its construction, as every number field: one left to the constructor holds `undefined` first,
   *  and V8 then boxes every fraction written into it, an allocation each write. */
  ahead = 0
  /** Times the pool was emptied (`restart`): the renderer clears its window when it changes. */
  restarts = 0
  /** Times its space switched (`reshape`), and the move of its particles' frame since the renderer
   *  last re-expressed them (`FrameMove`), which it sets back to none once it has. */
  reframes = 0
  readonly reframe = stillFrame()
  /** Set by the renderer while the view culls the effect (`ParticleSpawn.cull`): its rate spawns
   *  nothing, and, culled to `'pause'`, its clock stands. */
  culled = false
  /** Live particles at the GPU's last count, read back a few images late (`ParticleHandle.alive`),
   *  and whether the page reads them, which keeps them counted. */
  alive = 0
  counted = false
  /** The world's effects quality level (`world.quality`), set at each of its frames: the renderer
   *  spawns its share of the rate at it (`ParticleSpawn.qualityShare`). */
  effects: QualityLevel = 'max'
  /** Whether its world's clock is paused (`world.clock.paused`), set as it changes: its clock
   *  stands as `paused` stands it — nothing born, none in flight moved, the image held. */
  held = false

  /** `shape` checked already (`poolShape`); `origin` and `orientation`, the emitter's place and turn
   *  as the page gave them (`place`). */
  constructor(
    { capacity, emitPerFrame, space }: PoolShape,
    spawn: ResolvedSpawn,
    origin?: ParticleSpawn['origin'],
    orientation?: ParticleSpawn['orientation'],
  ) {
    this.capacity = capacity
    this.emitPerFrame = emitPerFrame
    this.space = space
    this.spawn = spawn
    this.place(origin, orientation)
    this.anchor = Float64Array.from(this.origin)
    this.stood = Float64Array.from(this.origin)
    this.ahead = spawn.warmup ?? 0
  }

  /** Takes another shape, checked already (`poolShape`): the renderer brings its buffers to the
   *  capacity and the births an image at its next image, the newest live particles kept where they
   *  fit (Niagara's reallocation in place), a pool it refused looked at again for another capacity;
   *  births staged past the new count an image are dropped; a space switched leaves the live
   *  particles where they stand, re-expressed by the renderer in the new one (`reframe`) — a
   *  world-space pool anchored where the emitter stands. */
  reshape({ capacity, emitPerFrame, space }: PoolShape) {
    // Another capacity is looked at again: one the device binds is stepped again.
    if (capacity !== this.capacity) this.refused = false
    this.capacity = capacity
    this.emitPerFrame = emitPerFrame
    const over = this.staged - emitPerFrame
    if (over > 0) {
      this.staged = emitPerFrame
      this.emitted -= over
      this.dropped += over
    }
    if (space === this.space) return
    switchFrame(this.reframe, space, this.origin, this.orientation, this.anchor)
    if (space === 'world') this.anchor.set(this.origin)
    this.space = space
    this.reframes++
  }

  /** Takes the emitter's spawn as resolved anew, every module — its place is its own (`place`) —,
   *  its revision counted where it `rewrites` a field the GPU's words of the pool hold. */
  respawn(spawn: ResolvedSpawn, rewrites: boolean) {
    this.spawn = spawn
    if (rewrites) this.revision++
  }

  /** Moves the emitter to `origin` and turns it to `orientation`, each where given, as the page
   *  holds them — any array of numbers, or a vector's fields (`readPlace`), checked already: a
   *  world-space pool's next births spread from where it stood, a local-space pool's particles go
   *  with it. */
  place(origin?: ParticleSpawn['origin'], orientation?: ParticleSpawn['orientation']) {
    if (origin) readPlace(this.origin, origin)
    if (orientation) readPlace(this.orientation, orientation)
  }

  /** Asks `count` births at the next step, as many as its births have room for — none while it is
   *  `refused` or `cleared` —; returns those taken, the rest counted in `dropped`. */
  birth(count: number) {
    const taken =
      this.refused || this.cleared ? 0 : Math.min(count, this.emitPerFrame - this.staged)
    this.dropped += count - taken
    if (taken <= 0) return 0
    this.staged += taken
    this.emitted += taken
    this.liveFor = Math.max(this.liveFor, this.spawn.lifetimeMost + MAX_STEP)
    return taken
  }

  /** Whether the next image steps it: unless it is `cleared`, time asked ahead, or, unless its
   *  clock stands, a birth asked, a particle still alive or a rate that spawns. A pool that does not
   *  move neither dispatches nor keeps the image from being held. */
  get moving() {
    const { active, rate = 0 } = this.spawn,
      spawns = active !== false && rate > 0 && !this.culled
    return (
      !this.refused &&
      !this.cleared &&
      (this.ahead > 0 || (!this.stands && (this.staged > 0 || this.liveFor > 0 || spawns)))
    )
  }

  /** Whether the view culls it to clear (`'asleepAndClear'`, the default reaction): emptied, its
   *  state on the device given back as Niagara frees a culled instance's data, nothing born nor
   *  stepped until the view wakes it, its warm-up asked again then. */
  get cleared() {
    return this.culled && (this.spawn.cull?.reaction ?? 'asleepAndClear') === 'asleepAndClear'
  }

  /** Whether its clock stands: `paused`, a time scale of 0, its world's clock paused (`held`), or
   *  culled to `'pause'`. */
  get stands() {
    const { paused, timeScale, cull } = this.spawn
    return !!paused || timeScale === 0 || this.held || (this.culled && cull?.reaction === 'pause')
  }

  /** A frame of the world `seconds` long begins: where the emitter stands is kept (`stood`), and
   *  the seconds times `timeScale` (Niagara's time dilation) are added to the time the next step
   *  takes; a pool that does not move, or whose clock stands, lets them pass untaken, so a held
   *  image's time never flings the next newborn particles. */
  advance(seconds: number) {
    this.stood.set(this.origin)
    this.span = seconds * (this.spawn.timeScale ?? 1)
    if (this.moving && !this.stands) this.pending += this.span
  }

  /** Empties the pool (Niagara's reset): its particles gone, its births numbered from 0 again and
   *  its clock at 0 at its next step, its `warmup` asked ahead again. */
  restart() {
    this.restarts++
    this.staged = this.pending = this.liveFor = 0
    this.ahead = this.spawn.warmup ?? 0
  }
}

/** The emitter's spawn (`ParticleSpawn`) with what the pool and the renderer read at every image
 *  resolved: its acceleration, its blend, its softness, its pass, and the longest a particle lives.
 *  Its place and turn are the pool's (`ParticlePool.origin`), none here. */
export interface ResolvedSpawn extends Readonly<Omit<ParticleSpawn, 'origin' | 'orientation'>> {
  readonly origin?: undefined
  readonly orientation?: undefined
  readonly acceleration: readonly [number, number, number]
  readonly blend: ParticleBlend
  readonly softness: number
  readonly translucencyPass: TranslucencyPass
  readonly lifetimeMost: number
}
