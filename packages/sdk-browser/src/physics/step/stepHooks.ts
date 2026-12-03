import { createListeners, type Listeners } from '../../../../sdk-core/src/runtime/listeners.ts'
import { MAX_CATCH_UP_STEPS } from '../../../../sdk-core/src/physics/options.ts'

/**
 * Steps between the step a page's hook runs at (`world.physics.onStep`) and the state it reads:
 * the most a frame catches up, and one. The clock never owes a step past the newest state the page
 * holds by more (`../session/sessionFrame.ts`), nor a frame more than the catch-up, so the state
 * read is always one the simulation delivered — at rest, the state it rests in —, whatever the
 * display's rate or the worker's speed. Declared beside the hooks, which the core holds, apart
 * from the reads that hold the states that long (`./stepReads.ts`), which the physics family
 * alone runs.
 */
export const STEP_DELAY = MAX_CATCH_UP_STEPS + 1

/** The page's hooks run at each fixed step (`world.physics.onStep`): told the step, counted from
 *  the simulation's start, and its seconds. */
export type StepHooks = Listeners<[step: number, dt: number]>

export const createStepHooks = (): StepHooks => createListeners<[step: number, dt: number]>()

/** The handle's per-step hooks (`world.physics.onStep`), a frame asked by `invalidate` as one
 *  comes, and the delay of what they read (`stepDelay`). */
export const stepHookControls = (hooks: StepHooks, invalidate: () => void) => ({
  /**
   * Runs `hook` on the page at each fixed step, in order, told the step — counted from the
   * simulation's start, as a contact event's `step` — and its seconds (`fixedStep`): once a step, a
   * frame that catches up several running it before each, none while the clock stands still but
   * for the steps `step()` asks; the world asks frames while one is held. What it writes — a
   * vehicle's drive or spec, a body's velocity, impulse, force, torque or place, a body or a
   * vehicle added or removed — lands on that very step, a force acting over that step alone; what
   * the page writes outside the hooks goes with the frame's first step, a kinematic body moved
   * there reaching its place in that one step. What the page reads of the simulation while a hook
   * is held — a body's `velocity`, `angularVelocity` and `asleep`, a vehicle's `speed`, `rpm`,
   * `gear` and `wheelStates` — is the state `stepDelay` steps before the step running, so the same
   * writes at the same steps make the same trajectory at any display rate; the bodies are drawn at
   * their newest. A hook added to a running world reads, for its first `stepDelay` steps, the
   * state the page held as it came. A hook's throw is reported and the step goes on. A session
   * opened again (a `budget` written) counts its steps from 0.
   * @returns What removes it; the world's disposal removes them all.
   * @throws TypeError for a hook that is no function.
   * @example
   * const stop = world.physics.onStep((step) =>
   *   car.drive({ throttle: step < 120 ? 1 : 0, brake: 0, steer: 0, handbrake: false }),
   * )
   */
  onStep(hook: (step: number, dt: number) => void): () => void {
    if (typeof hook !== 'function')
      throw new TypeError(`physics.onStep takes a function, not ${String(hook)}.`)
    const off = hooks.subscribe(hook)
    invalidate()
    return off
  },
  /** Steps between the step a hook runs at (`onStep`) and the state it reads: at step `k`, the
   *  bodies and vehicles stand as step `k − stepDelay` left them. */
  get stepDelay() {
    return STEP_DELAY
  },
})
