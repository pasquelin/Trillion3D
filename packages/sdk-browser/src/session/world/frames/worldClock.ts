import { createListeners } from '../../../../../sdk-core/src/runtime/listeners.ts'
import {
  flagSetting,
  memberSetting,
  numberSetting,
  rulesOf,
} from '../../../../../sdk-core/src/contracts/settingRules.ts'

/** The bounds of a world's time dilation, the reference's global ones (`MinGlobalTimeDilation`,
 *  `MaxGlobalTimeDilation` in `BaseGame.ini`): a world slowed to a standstill is a paused one. */
const MIN_TIME_DILATION = 0.0001
const MAX_TIME_DILATION = 20

/** What the world's clock's fields take: a pause, a dilation within the reference's global bounds. */
export const WORLD_CLOCK_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the world's time stands still (the reference's `SetGamePaused`): no material graph's
     *  `time`, clip, sequence, particle, physics step, pawn's controller step or sound of the world
     *  moves — a sound marked `ui` plays on —; the world is still drawn, its camera moved.
     *  @defaultValue false */
    paused: flagSetting('paused', false),
    /** How fast the world's time runs against the real time, a factor of no unit, as the
     *  reference's (`AWorldSettings::TimeDilation`): 0.25 is a slow motion, every clocked part of
     *  the world slowed with it — a sound's pitch too —, 2 twice as fast; a finite number from
     *  0.0001 to 20, the reference's global bounds. Takes a number from 0.0001 to 20. @defaultValue
     *  1 */
    timeDilation: numberSetting('timeDilation', 1, [MIN_TIME_DILATION, MAX_TIME_DILATION]),
  }))()

/** `value` as the clock's `name`, refused by name where its rule (`WORLD_CLOCK_RULES`) does not take
 *  it (`memberSetting`). */
const ruled = <T>(name: keyof typeof WORLD_CLOCK_RULES, value: T) =>
  memberSetting(WORLD_CLOCK_RULES, 'world.clock', name, value)

/**
 * THE WORLD'S CLOCK (`world.clock`), the reference's world time (`UWorld::TimeSeconds`): the seconds the
 * world lived, which its frames step every clocked part of it by — a material graph's `time` and
 * the exposure's adaptation, the clips, the sequences, the particles, born and in flight, the
 * physics, a pawn's controller, the frame hooks' `delta` and `time`, and the world's sounds. Paused, it
 * stands and every one of them with it, as the reference's `SetGamePaused`: the world is still drawn, its
 * camera moved by the page or a gesture, the image's own clock runs. Dilated, a real second lives `timeDilation` of the
 * world's (`AWorldSettings::TimeDilation`, `SetGlobalTimeDilation`). Each frame's real seconds —
 * the display's interval, bounded after a pause of the loop, or the fixed time step — are mapped
 * here, from the time and real seconds of its last change: never a sum of dilated steps that
 * drifts. The time only moves on, as the reference's: no seek, which no clocked part of the world could
 * follow — a sequence seeks its own head (`sequence.seek`), a sound its own (`sound.seek`). A change
 * — a pause, a resume, a dilation — tells `onChange`'s listeners, the world's own parts among them,
 * which ask the next frame; a world that never changes it pays a product a frame.
 */
export class WorldClock {
  /** Its pause and its dilation, at their rules' defaults (`WORLD_CLOCK_RULES`) at first. */
  #paused: boolean = WORLD_CLOCK_RULES.paused.default
  #dilation: number = WORLD_CLOCK_RULES.timeDilation.default
  /** The world's time at the clock's last change, and the real seconds the frames had lived then. */
  #base = 0
  #from = 0
  /** The real seconds the world's frames lived since it began (`frames.ts`). */
  readonly #real: () => number
  readonly #changed = createListeners<[clock: WorldClock]>()

  /** @param real - The real seconds the world's frames lived since it began. */
  constructor(real: () => number) {
    this.#real = real
  }
  /** The world's time, in seconds, at its last frame: what its frames lived since it began, each
   *  real second counted `timeDilation` times, none while `paused`. Read only; 0 before the
   *  first frame. @defaultValue 0 @unit seconds */
  get time() {
    return this.#paused ? this.#base : this.#base + (this.#real() - this.#from) * this.#dilation
  }
  /** Whether the world's time stands still (the reference's `SetGamePaused`): no material graph's `time`,
   *  clip, sequence, particle, physics step, pawn's controller step or sound of the world moves — a
   *  sound marked `ui` plays on —; the world is still drawn, its camera moved. @defaultValue false */
  get paused() {
    return this.#paused
  }
  set paused(paused: boolean) {
    if (ruled('paused', paused) === this.#paused) return
    this.#rebase()
    this.#paused = paused
    this.#changed.emit(this)
  }
  /** How fast the world's time runs against the real time, a factor of no unit, as the reference's
   *  (`AWorldSettings::TimeDilation`): 0.25 is a slow motion, every clocked part of the world
   *  slowed with it — a sound's pitch too —, 2 twice as fast; a finite number from 0.0001 to 20,
   *  the reference's global bounds. @defaultValue 1 */
  get timeDilation() {
    return this.#dilation
  }
  set timeDilation(dilation: number) {
    if (ruled('timeDilation', dilation) === this.#dilation) return
    this.#rebase()
    this.#dilation = dilation
    this.#changed.emit(this)
  }
  /**
   * Hears each change of the clock — a pause, a resume, a dilation —, what a sound the page plays
   * itself binds to: its pause and its pace.
   * @param listener - Told the clock after the change.
   * @returns A function that stops it.
   */
  onChange(listener: (clock: WorldClock) => void) {
    return this.#changed.subscribe(listener)
  }
  /** The world seconds a frame of `seconds` real ones lives: none while paused, else the seconds
   *  times the dilation — the same seconds where it is 1. */
  _worldSeconds(seconds: number) {
    return this.#paused ? 0 : seconds * this.#dilation
  }
  /** Its listeners let go of: the world is disposed. */
  _dispose() {
    this.#changed.clear()
  }
  /** The time and real seconds a change of pace starts from. */
  #rebase() {
    this.#base = this.time
    this.#from = this.#real()
  }
}
