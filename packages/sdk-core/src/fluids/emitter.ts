/**
 * A PARTICLE EMITTER: the part of an effect that decides when particles are born, over a pool that
 * spawns, holds and steps them on the GPU (`./particles.ts`). It spawns `rate` births a second —
 * counted by the renderer at each step it takes (`particles/gpu/poolStep.ts`) — and any burst the
 * page asks, on its own clock: paused, slowed or sped up, stepped ahead, restarted. What each newborn
 * is drawn with — its place in the `shape`, its lifetime, speed and direction inside a cone, its
 * look — and what moves it are its modules (`./particleModules.ts`), which the GPU reads. The
 * processor never touches a particle.
 */
import { GRAVITY_PRESETS } from '../physics/options.ts'
import type { TranslucencyPass } from '../world/constants/index.ts'
import { checkModules } from './particleChecks.ts'
import type {
  ParticleBirth,
  ParticleCollision,
  ParticleColor,
  ParticleCulling,
  ParticleForces,
  ParticleQualityShare,
  ParticleKillVolume,
  ParticleOverLife,
  ParticleRange,
  ParticleVector,
} from './particleModules.ts'
import {
  PARTICLE_BLENDS,
  ParticlePool,
  type ParticleBlend,
  type ParticlePoolSpec,
} from './particles.ts'

/** What an emitter spawns with and moves its particles by: all of it can be changed while it lives
 *  (`ParticleEmitter.update`). */
export interface ParticleSpawn extends ParticleBirth, ParticleOverLife, ParticleForces {
  /** Particles born a second. @defaultValue 0 */
  rate?: number
  /** Seconds a particle lives, drawn from the range. @defaultValue 1 */
  lifetime?: ParticleRange
  /** Metres a second at birth along the cone, drawn from the range. @defaultValue 1 */
  speed?: ParticleRange
  /** The cone's axis, any non-zero vector, in the emitter's frame. @defaultValue [0, 1, 0] */
  direction?: ParticleVector
  /** The cone's half angle, radians, 0 to π: 0 sends every particle along `direction`, π in every
   *  direction. @defaultValue 0 */
  spread?: number
  /** Whether the rate spawns. A burst spawns whatever it says. @defaultValue true */
  active?: boolean
  /** The emitter's place in the world, metres: a move carries a local-space pool's particles, and
   *  spreads a world-space pool's births of the next image along the way. @defaultValue [0, 0, 0] */
  origin?: ParticleVector
  /** The emitter's turn, a unit quaternion `x, y, z, w`: its shape, its cone, its forces' places
   *  and a local-space pool's particles turn with it. @defaultValue [0, 0, 0, 1] */
  orientation?: readonly [number, number, number, number]
  /** Metres per second squared on every live particle, in the world; gravity by default. */
  acceleration?: ParticleVector
  /** How the particles blend. @defaultValue "additive" */
  blend?: ParticleBlend
  /** What the colour and the opacity are multiplied by at death, from 1 at birth, linearly with the
   *  age, where no `colorOverLife` is given. @defaultValue [1, 1, 1, 1] */
  fade?: ParticleColor
  /** Metres over which a particle fades before the surface behind it, along the view's depth; its
   *  largest `size` by default. */
  softness?: number
  /** The pass of the image the particles are drawn in (`Material.translucencyPass`); after the depth
   *  of field, apart from the scene, by default; `'afterMotionBlur'` lays them over the image after
   *  the temporal anti-aliasing and the motion blur. @defaultValue "afterDepthOfField" */
  translucencyPass?: TranslucencyPass
  /** A volume the particles die in. */
  killVolume?: ParticleKillVolume
  /** When the effect is culled: past a distance, or out of the view (`ParticleCulling`). */
  cull?: ParticleCulling
  /** The share of its rate and bursts spawned at each level of the world's effects quality
   *  (`ParticleQualityShare`); all of it at every level by default. */
  qualityShare?: ParticleQualityShare
  /** How its particles collide with the scene's depth (`ParticleCollision`); none, they pass
   *  through it. */
  collision?: ParticleCollision
  /** Whether its clock stands still (Niagara's `SetPaused`): nothing is born nor moves, its
   *  particles are drawn as they stand; an `advance` still steps it. @defaultValue false */
  paused?: boolean
  /** Seconds of the effect a second of the world (Niagara's time dilation): 0.5 plays it at half
   *  speed, its births with it; 0 or more. @defaultValue 1 */
  timeScale?: number
  /** Seconds stepped at once when the emitter is made and at each `restart` (Niagara's warm-up
   *  time), in steps of a fifteenth: clouds and smoke formed from the first image. @defaultValue 0 */
  warmup?: number
}

/** An emitter and its pool: the pool's own spec (`capacity` is required) and the spawn. */
export interface ParticleEmitterSpec extends ParticlePoolSpec, ParticleSpawn {
  /** Seed of the hash every draw of a newborn comes from. @defaultValue 1 */
  seed?: number
}

/** `range` as `[min, max]`. */
export const rangeOf = (range: ParticleRange): readonly [number, number] =>
  typeof range === 'number' ? [range, range] : [range[0], range[1]]

/** Refuses `seconds` unless finite, 0 or more. */
function checkTime(seconds: number) {
  if (!(seconds >= 0 && seconds < Infinity))
    throw new Error('PARTICLE_TIME: a time scale, a warm-up and an advance are finite, 0 or more')
}

/** The spawn's checks: each refused by name. */
function checked(spawn: ParticleSpawn) {
  const { rate = 0, lifetime = 1, speed = 1, direction = [0, 1, 0], spread = 0 } = spawn
  if (!(rate >= 0) || !Number.isFinite(rate))
    throw new Error('PARTICLE_RATE: a rate is a finite count of particles a second, 0 or more')
  const [life, pace] = [rangeOf(lifetime), rangeOf(speed)]
  if (![...life, ...pace].every(Number.isFinite) || !(Math.min(...life) > 0))
    throw new Error(
      'PARTICLE_SPAWN: a lifetime is positive and a speed finite, as a number or [min, max]',
    )
  if (direction.length !== 3 || !direction.every(Number.isFinite) || !direction.some(Boolean))
    throw new Error('PARTICLE_DIRECTION: a direction is three finite numbers, not all zero')
  if (!(spread >= 0 && spread <= Math.PI))
    throw new Error('PARTICLE_SPREAD: a cone has a half angle from 0 to π radians')
  const { timeScale = 1, warmup = 0 } = spawn
  checkTime(timeScale)
  checkTime(warmup)
  if (!PARTICLE_BLENDS.includes(spawn.blend ?? 'additive'))
    throw new Error(`PARTICLE_BLEND: a pool blends as ${PARTICLE_BLENDS.join(' or ')}`)
  checkModules(spawn)
  return Math.max(...life)
}

export class ParticleEmitter {
  readonly pool: ParticlePool
  /** The spawn as the page gave it, every update merged in. */
  private spec: ParticleSpawn

  constructor(spec: ParticleEmitterSpec) {
    this.spec = { ...spec }
    this.pool = new ParticlePool(spec, resolved(this.spec, checked(this.spec)))
    this.pool.seed = (spec.seed ?? 1) >>> 0
  }

  /** Changes what the emitter spawns with and moves by, from the next particle on for what a
   *  particle is born with, at once for the rest; a field left out stays. A patch of the place and
   *  the turn alone — an emitter following its actor at every image — writes them and nothing else. */
  update(patch: ParticleSpawn) {
    let placeOnly = true
    for (const key in patch) placeOnly &&= key === 'origin' || key === 'orientation'
    if (placeOnly) {
      checkModules({ origin: patch.origin, orientation: patch.orientation })
      if (patch.origin) this.spec.origin = patch.origin
      if (patch.orientation) this.spec.orientation = patch.orientation
      this.pool.place(patch.origin, patch.orientation)
      return
    }
    const next = { ...this.spec, ...patch }
    this.pool.respawn(resolved(next, checked(next)))
    this.spec = next
  }

  /** Spawns `count` particles at the next image, whatever the rate and `active` say — their share
   *  at the world's effects quality (`qualityShare`), its floor and one at least, as Niagara's
   *  burst. */
  burst(count: number) {
    const { spawn, effects } = this.pool,
      share = spawn.qualityShare?.[effects] ?? -1
    this.pool.birth(share >= 0 && count > 0 ? Math.max(Math.floor(count * share), 1) : count)
  }

  /** Steps the effect `seconds` ahead at the next image, whatever `paused` says (Niagara's
   *  `AdvanceSimulation`): a warm-up, a seek forward; refused by name unless finite, 0 or more. */
  advance(seconds: number) {
    checkTime(seconds)
    this.pool.ahead += seconds
  }
}

/** `spec` with what the pool reads of it resolved: its place, its turn, its blend, its softness,
 *  its pass and the longest life, `most`. */
function resolved(spec: ParticleSpawn, most: number) {
  const size = rangeOf(spec.size ?? 0.1)
  const softness = spec.softness ?? Math.max(...size)
  if (!(Math.min(...size) > 0) || !(softness > 0))
    throw new Error('PARTICLE_SIZE: a particle has a positive size and softness')
  return Object.freeze({
    ...spec,
    origin: spec.origin ?? ([0, 0, 0] as const),
    orientation: spec.orientation ?? ([0, 0, 0, 1] as const),
    acceleration: spec.acceleration ?? ([0, -GRAVITY_PRESETS.earth, 0] as const),
    blend: spec.blend ?? 'additive',
    softness,
    translucencyPass: spec.translucencyPass ?? 'afterDepthOfField',
    lifetimeMost: most,
  })
}
