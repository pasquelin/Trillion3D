/**
 * A PARTICLE EMITTER: the part of an effect that decides when particles are born, over a pool that
 * spawns, holds and steps them on the GPU (`./particles.ts`). It spawns `rate` births a second —
 * counted by the renderer at each step it takes (`modules/particles/gpu/poolStep.ts`) — and any burst the
 * page asks, on its own clock: paused, slowed or sped up, stepped ahead, restarted. What each newborn
 * is drawn with — its place in the `shape`, its lifetime, speed and direction inside a cone, its
 * look — and what moves it are its modules (`./particleModules.ts`), which the GPU reads. The
 * processor never touches a particle.
 */
import type { TranslucencyPass } from '../../world/constants/index.ts'
import type { XYZLike, XYZWLike } from '../../world/math/likes.ts'
import { EngineError } from '../../contracts/cache.ts'
import { checkModules, checkPlace, finiteRange } from './particleChecks.ts'
import { floored, PARTICLE_TOPS } from './particleBounds.ts'
import type {
  ParticleBirth,
  ParticleCollision,
  ParticleColor,
  ParticleCulling,
  ParticleCurlNoise,
  ParticleForces,
  ParticleQualityShare,
  ParticleKillVolume,
  ParticleOverLife,
  ParticleRange,
  ParticleVector,
  ParticleWind,
} from './particleModules.ts'
import { PARTICLE_BLENDS, ParticlePool, type ParticleBlend } from './particles.ts'
import { poolShape, type ParticlePoolSpec } from './poolShape.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { spawnRecord } from './spawnRecord.ts'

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
  /** The emitter's place in the world, metres — three numbers in any array, or a vector's `x, y, z`
   *  (an actor's `position`) —: a move carries a local-space pool's particles, and spreads a
   *  world-space pool's births of the next image along the way. @defaultValue [0, 0, 0] */
  origin?: ArrayLike<number> | XYZLike
  /** The emitter's turn, a unit quaternion `x, y, z, w` in any array or as its fields (an actor's
   *  `quaternion`): its shape, its cone, its forces' places and a local-space pool's particles turn
   *  with it. @defaultValue [0, 0, 0, 1] */
  orientation?: ArrayLike<number> | XYZWLike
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
  /** When the effect is culled: past a distance, or out of the view (`ParticleCulling`). Read when
   *  the emitter is made and at each `update`: written into after, with no `update`, it changes
   *  nothing. */
  cull?: ParticleCulling
  /** The share of its rate and bursts spawned at each level of the world's effects quality
   *  (`ParticleQualityShare`); all of it at every level by default. Read when the emitter is made
   *  and at each `update`, as every option: written into after, with no `update`, it changes
   *  nothing. */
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

/** What an emitter's update changes (`ParticleEmitter.update`): its spawn, and its pool's shape —
 *  capacity, births an image, space —, each left out staying. */
export interface ParticleEmitterUpdate extends ParticleSpawn, Partial<ParticlePoolSpec> {}

/** `range` as `[min, max]`. */
export const rangeOf = (range: ParticleRange): readonly [number, number] =>
  typeof range === 'number' ? [range, range] : [range[0], range[1]]

/** Refuses `seconds` — a time scale, a warm-up, an advance — unless finite, 0 or more. */
function checkTime(seconds: number, path: 'timeScale' | 'warmup' = 'warmup') {
  if (seconds === undefined || !floored(seconds, path))
    throw new Error('PARTICLE_TIME: a time scale, a warm-up and an advance are finite, 0 or more')
}

/** The spawn's checks: each refused by name. */
function checked(spawn: ParticleSpawn) {
  const { rate = 0, lifetime = 1, speed = 1, direction = [0, 1, 0], spread = 0 } = spawn
  if (!floored(rate, 'rate'))
    throw new Error('PARTICLE_RATE: a rate is a finite count of particles a second, 0 or more')
  const life = finiteRange(lifetime) && rangeOf(lifetime)
  if (!finiteRange(speed) || !life || !life.every((x) => floored(x, 'lifetime')))
    throw new Error(
      'PARTICLE_SPAWN: a lifetime is positive and a speed finite, as a number or [min, max]',
    )
  if (direction.length !== 3 || !direction.every(Number.isFinite) || !direction.some(Boolean))
    throw new Error('PARTICLE_DIRECTION: a direction is three finite numbers, not all zero')
  if (!(floored(spread, 'spread') && spread <= PARTICLE_TOPS.spread))
    throw new Error('PARTICLE_SPREAD: a cone has a half angle from 0 to π radians')
  const { timeScale = 1, warmup = 0 } = spawn
  checkTime(timeScale, 'timeScale')
  checkTime(warmup)
  if (!PARTICLE_BLENDS.includes(spawn.blend ?? 'additive'))
    throw new Error(`PARTICLE_BLEND: a pool blends as ${PARTICLE_BLENDS.join(' or ')}`)
  checkModules(spawn)
  return maxOf(life)
}

export class ParticleEmitter {
  readonly pool: ParticlePool
  /** The spec as the page gave it, every update merged in. */
  private spec: ParticleEmitterSpec

  constructor(spec: ParticleEmitterSpec) {
    this.spec = { ...spec }
    checkPlace(spec.origin, spec.orientation)
    const shape = poolShape(spec)
    const spawn = resolved(this.spec, checked(this.spec))
    this.pool = new ParticlePool(shape, spawn, spec.origin, spec.orientation)
    this.pool.seed = (spec.seed ?? 1) >>> 0
  }

  /** Changes what the emitter spawns with and moves by, from the next particle on for what a
   *  particle is born with, at once for the rest, and its pool's shape, its live particles kept
   *  (`ParticlePool.reshape`); a field left out stays — births an image the page never set follow
   *  the capacity —, a refused patch changes nothing. A patch of the place and the turn alone — an
   *  emitter following its actor at every image — writes them and nothing else, nothing
   *  allocated. */
  update(patch: ParticleEmitterUpdate) {
    const { origin, orientation } = patch
    checkPlace(origin, orientation)
    let placeOnly = true
    for (const key in patch) placeOnly &&= key === 'origin' || key === 'orientation'
    if (!placeOnly) {
      const next = { ...this.spec, ...patch }
      const shape = poolShape(next),
        spawn = resolved(next, checked(next))
      this.pool.respawn(spawn, rewrites(patch, this.spec))
      this.pool.reshape(shape)
      this.spec = next
    }
    this.pool.place(origin, orientation)
  }

  /** Spawns `count` particles at the next image, whatever the rate and `active` say — their share
   *  at the world's effects quality (`qualityShare`), its floor and one at least, as Niagara's
   *  burst; refused by name unless a whole number, 0 or more. */
  burst(count: number) {
    if (!(Number.isInteger(count) && count >= 0))
      throw new EngineError(
        'PARTICLE_BURST',
        'PARTICLE_BURST: a burst is a whole number of particles, 0 or more',
      )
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

/** The spawn's fields the renderer reads at every image — the steps' words, the draw's, the
 *  culling, the order and the clock —, none of them in a pool's words on the GPU: a change of them
 *  alone leaves its revision (`ParticlePool.revision`), so a page changing one at every frame costs
 *  the GPU nothing. */
const READ_EACH_IMAGE: ReadonlySet<string> = new Set([
  // The pool's shape: the renderer brings its buffers to it (`modules/particles/gpu/poolReshape.ts`).
  'capacity',
  'emitPerFrame',
  'space',
  'rate',
  'active',
  'paused',
  'timeScale',
  'warmup',
  'cull',
  'qualityShare',
  'acceleration',
  'inheritVelocity',
  'fade',
  'softness',
  'stretch',
  'blend',
  'translucencyPass',
  'sortPriority',
  'sortOrderHint',
  'emitterOrder',
  'origin',
  'orientation',
])

/** Whether two winds blow alike on the GPU's words — present or not, one resistance —: the air's
 *  velocity is the steps' words alone. */
const sameAir = (a?: ParticleWind, b?: ParticleWind) => !a === !b && a?.resistance === b?.resistance

/** Whether two curl noises are alike on the GPU's words: their drift is the steps' words alone. */
const sameNoise = (a?: ParticleCurlNoise, b?: ParticleCurlNoise) =>
  !a === !b && a?.strength === b?.strength && a?.frequency === b?.frequency && a?.seed === b?.seed

/** Whether `patch` changes from `was` a field a pool's words on the GPU hold — its modules' words,
 *  its curves, the sets of modules its programs are compiled for. */
function rewrites(patch: ParticleEmitterUpdate, was: ParticleSpawn) {
  for (const key in patch) {
    const field = key as keyof ParticleSpawn
    if (READ_EACH_IMAGE.has(field) || patch[field] === was[field]) continue
    if (
      field === 'wind'
        ? sameAir(patch.wind, was.wind)
        : field === 'curlNoise' && sameNoise(patch.curlNoise, was.curlNoise)
    )
      continue
    return true
  }
  return false
}

/** `spec` with what the pool reads of it resolved — its blend, its softness, its pass and the
 *  longest life, `most` —, one shape whatever the page wrote (`spawnRecord`). */
function resolved(spec: ParticleSpawn, most: number) {
  const given = spec.size ?? 0.1,
    size = rangeOf(given)
  const softness = spec.softness ?? maxOf(size)
  if (
    !finiteRange(given) ||
    !size.every((x) => floored(x, 'size')) ||
    !floored(softness, 'softness')
  )
    throw new Error('PARTICLE_SIZE: a particle has a finite positive size and softness')
  return spawnRecord(spec, softness, most)
}
