// A particle effect's life on a sequence's clock: Unreal's Niagara System track and its spawn section
// (`MovieSceneNiagaraSystemTrackTemplate.cpp`) — before the section the effect is cleared and spawns
// nothing; at its start it starts again from its beginning (`Activate`); inside it, it spawns
// (`ActivateIfInactive`); past its end it spawns no more and its particles live out
// (`SetSystemInactive`), or are cleared (`Deactivate`), or it runs on. Its age follows the world's
// time (`TickDeltaTime`), or the head (`DesiredAge`): paused on the world's time, stepped to the head,
// restarted and stepped again when the head goes back, so a scrub replays the same effect.
import { invalidSequence } from './keys.ts'
import { registers, TIME } from './registers.ts'
import { span, type TrackRun } from './trackRun.ts'

/** What a particles track drives: the engine's `ParticleHandle` (`world.particles.add`). */
export interface SequenceParticleEffect {
  /** Starts or stops its rate, and stops or starts its clock. */
  update(patch: { active?: boolean; paused?: boolean }): void
  /** Empties it, its clock back at 0. */
  restart(): void
  /** Steps it `seconds` ahead, paused or not. */
  advance(seconds: number): void
  /** The times it was emptied, whoever emptied it — its `restart`, its pool woken from a cull to
   *  clear, its module started again —, when it tells them: a head that sets its age brings it
   *  back to that age after one it did not ask (`ParticleHandle.restarts`). */
  readonly restarts?: number
}

/** What an effect does once the head passes its section's end (`ParticlesTrack.endBehavior`):
 *  Unreal's `SetSystemInactive`, `Deactivate` and `None`. */
export const PARTICLES_END_BEHAVIORS = ['inactive', 'clear', 'none'] as const
/** How an effect's age follows the head (`ParticlesTrack.ageUpdate`): Unreal's `TickDeltaTime` and
 *  `DesiredAge`. */
export const PARTICLES_AGE_UPDATES = ['tick', 'desiredAge'] as const

/** A particle effect's life on the sequence's clock (Unreal's Niagara System track, its one spawn
 *  section): cleared and spawning nothing before `start`, started again from its beginning there,
 *  spawning until `end`. */
export interface ParticlesTrack {
  /** Always `'particles'`: the track's kind. */
  readonly kind: 'particles'
  /** The effect. */
  effect: SequenceParticleEffect
  /** Its section's first second. */ start: number
  /** Its section's last second. */ end: number
  /** Past the end: `'inactive'` (the default) spawns no more and lets its particles live out,
   *  `'clear'` clears them, `'none'` runs on. */
  endBehavior?: (typeof PARTICLES_END_BEHAVIORS)[number]
  /** `'tick'` (the default): the world's time moves its age; `'desiredAge'`: the head sets it — the
   *  seconds from the start —, the effect paused on the world's time, stepped to it, restarted and
   *  stepped again when the head goes back. */
  ageUpdate?: (typeof PARTICLES_AGE_UPDATES)[number]
}

/** Where the head last stood about the section: nowhere yet, before it, inside, after it. */
const NONE = 0,
  BEFORE = 1,
  INSIDE = 2,
  AFTER = 3

/** Seconds of age a head may go back by without a restart: a float's rounding of a frame. */
const AGE_SLACK = 1e-4

class ParticlesRun implements TrackRun {
  private phase = NONE
  /** The age the head last set, in `desiredAge`: the effect's age, which the next step goes from. */
  private age = 0
  /** The effect's restarts (`SequenceParticleEffect.restarts`) as its last restart by the track
   *  left them: one more since, it was emptied under the track, its age 0 again. */
  private restarts: number | undefined
  private readonly track: Required<Omit<ParticlesTrack, 'kind'>>
  constructor(track: Required<Omit<ParticlesTrack, 'kind'>>) {
    this.track = track
  }
  write() {
    const t = registers[TIME],
      { effect, start, end, ageUpdate } = this.track
    const phase = t < start ? BEFORE : t < end ? INSIDE : AFTER
    if (phase !== this.phase) this.enter(phase)
    // The head sets the age from the section's start on, past its end too, as Unreal's.
    if (ageUpdate !== 'desiredAge' || phase === BEFORE) return
    const desired = t - start
    // Emptied under it — the page's own `restart`, its pool woken from a cull to clear, the
    // particles module started again —: from 0, brought back to the head's age as on a jump.
    if (effect.restarts !== this.restarts) {
      this.restarts = effect.restarts
      this.age = 0
    }
    if (desired < this.age - AGE_SLACK) this.restart()
    if (desired > this.age) effect.advance(desired - this.age)
    this.age = desired
  }
  /** The head entered `phase`: the effect cleared and stopped before the section, started again
   *  from its beginning at its start, set spawning again from after it, and past its end left as
   *  `endBehavior` says. A head that sets the age takes the effect off the world's time, and starts
   *  it from its beginning wherever it first stands. */
  private enter(phase: number) {
    const { effect, endBehavior, ageUpdate } = this.track,
      from = this.phase
    this.phase = phase
    if (from === NONE && ageUpdate === 'desiredAge') {
      effect.update({ paused: true })
      if (phase === AFTER) this.restart()
    }
    if (phase === BEFORE) {
      this.restart()
      effect.update({ active: false })
    } else if (phase === INSIDE) {
      if (from !== AFTER) this.restart()
      effect.update({ active: true })
    } else if (endBehavior !== 'none') {
      if (endBehavior === 'clear') this.restart()
      effect.update({ active: false })
    }
  }
  /** Empties the effect, its age back at 0. */
  private restart() {
    const { effect } = this.track
    effect.restart()
    this.restarts = effect.restarts
    this.age = 0
  }
  release() {
    // The effect given back to the world's time.
    if (this.track.ageUpdate === 'desiredAge') this.track.effect.update({ paused: false })
    this.phase = NONE
  }
}

/** Refuses `value` unless one of `names`. */
function oneOf(value: string, names: readonly string[], what: string) {
  if (!names.includes(value))
    throw invalidSequence(`${what} "${String(value)}" is none of ${names.join(', ')}`)
}

/** A particles track compiled: its effect, span and behaviours checked. */
export function particlesRun(track: ParticlesTrack, what: string): TrackRun {
  span(track, what)
  const { effect, endBehavior = 'inactive', ageUpdate = 'tick' } = track
  const methods = ['update', 'restart', 'advance'] as const
  if (!methods.every((name) => typeof effect?.[name] === 'function'))
    throw invalidSequence(`${what} needs an effect`)
  oneOf(endBehavior, PARTICLES_END_BEHAVIORS, `${what}'s endBehavior`)
  oneOf(ageUpdate, PARTICLES_AGE_UPDATES, `${what}'s ageUpdate`)
  return new ParticlesRun({ effect, start: track.start, end: track.end, endBehavior, ageUpdate })
}
