import { MAX_CATCH_UP_STEPS } from '../../../../sdk-core/src/physics/options.ts'

/**
 * THE SIMULATION'S CLOCK IS THE FRAMES'. Each frame the world draws, the seconds it advanced
 * (`FrameInfo.delta`: on the display's grid, bounded after a pause), times `timeScale` and none
 * while paused, are owed to the simulation in fixed steps of `step` seconds; one frame owes
 * `MAX_CATCH_UP_STEPS` at most, the time past them dropped (slow motion, never a spiral). The
 * worker is asked for a whole count of steps (`steps`), so the same frames owe the same steps,
 * whatever the worker's speed, short of a `limit` the page sets while it waits on a slower one.
 * A frame whose clock stepped back owes nothing: time never runs backwards.
 *
 * A frame is drawn where the frame before left the clock, one step behind (`drawn`): the worker
 * steps a frame's time once that frame has sent it, so the newest state a frame can hold is the
 * one the frame before asked for, and one step behind it the two states that bracket the drawn
 * time are both there whenever the worker keeps up. The clock moves at the frame's start, before
 * the controller (`frames/frames.ts`): everything the frame draws, the character the controller
 * moves first included, reads that one time.
 *
 * A paused clock owes nothing but the whole steps a page asks of it (`step`): its next frames take
 * them, `MAX_CATCH_UP_STEPS` a frame at most and never past `limit`, then it stands still again.
 *
 * Its step is the world's fixed step, written live (`restep`): the steps owed from then on are of
 * the new one, the time owed short of a step kept.
 */
export function createStepClock(step: number) {
  let steps = 0,
    owed = 0,
    asked = 0
  /** The time the frame draws: `owed` seconds past the page's step `step`. */
  const drawn = { step: -1, owed: 0 }
  const pace = createStepPace(step, drawn)
  const clock = {
    paused: false,
    timeScale: 1,
    /** Its fixed step: what the time owed is cut into, and what the drawing between two states
     *  reads (`along`), written live (`restep`). */
    pace,
    /** Fixed steps owed since the clock began: the page's step the worker is asked to reach. */
    get steps() {
      return steps
    },
    drawn: drawn as DrawnTime,
    /** The simulated seconds the last frame moved the clock by, the time dropped not counted: what
     *  a force the page applied acts over (`../session/sessionPushes.ts`). */
    advanced: 0,
    /** The share of the last frame's time its steps fell short of: the time they left owed over
     *  the time it moved the clock by (`advanced`); none for a frame owing no step — its writes
     *  wait for the next that owes one —, nor for a paused clock's. What a node the page poses in
     *  the frame stands ahead of the simulation by, in its move since the frame before
     *  (`createKinematicMoves`, `../bodies/bodies.ts`). */
    behind: 0,
    /** Steps asked of the paused clock (`step`) its frames have not taken yet. */
    get asked() {
      return asked
    },
    /** Asks the paused clock for `count` more whole steps, taken by its next frames; dropped once
     *  it runs again. */
    step(count: number) {
      asked += count
    },
    /** A frame `seconds` after the last: it is drawn where the clock stood, and its simulated time
     *  is owed — paused, the steps asked of it alone —, the clock never past the page's step
     *  `limit`: there it waits, the time beyond dropped. Returns the steps it adds. */
    frame(seconds: number, limit = Infinity) {
      const step = pace.fixedStep
      drawn.step = steps - 1
      drawn.owed = owed
      clock.advanced = clock.behind = 0
      if (clock.paused) return takeAsked(limit)
      asked = 0
      if (!(seconds > 0) || steps >= limit) return 0
      const before = owed
      owed = Math.min(owed + seconds * clock.timeScale, MAX_CATCH_UP_STEPS * step)
      let taken = 0
      for (; owed >= step; taken++) owed -= step
      if (steps + taken >= limit) [taken, owed] = [limit - steps, 0]
      steps += taken
      clock.advanced = taken * step + owed - before
      // A step taken, it moved the clock by more than the time it left owed: a share under 1.
      if (taken > 0) clock.behind = owed / clock.advanced
      return taken
    },
  }
  /** The steps asked of the paused clock a frame takes, the clock never past `limit`. */
  const takeAsked = (limit: number) => {
    const taken = Math.max(0, Math.min(asked, MAX_CATCH_UP_STEPS, limit - steps))
    asked -= taken
    steps += taken
    clock.advanced = taken * pace.fixedStep
    return taken
  }
  return clock
}

/** The step clock's fixed step, `step` seconds until one is written live (`restep`), and the
 *  simulated time it reckons the drawn time at (`since`). */
function createStepPace(step: number, drawn: DrawnTime) {
  /** The page's step the last step written took over at, and the step before it. */
  let mark = -Infinity,
    last = step
  const pace = {
    /** Seconds of one fixed step. */
    fixedStep: step,
    /** The fixed step `seconds` from the page's step `at` on, the one the worker stands at: the
     *  steps the next frames owe are of it, those before `at` of the last (`since`). */
    restep(seconds: number, at: number) {
      ;[mark, last, pace.fixedStep] = [at, pace.fixedStep, seconds]
    },
    /** Simulated seconds from the page's step `from` to the time drawn, 0 before it: a time drawn
     *  short of the last step written reckoned in the step before it. */
    since: (from: number) =>
      Math.max(
        0,
        drawn.step >= mark
          ? (drawn.step - from) * pace.fixedStep + drawn.owed
          : (drawn.step - mark) * last + (mark - from) * pace.fixedStep + drawn.owed,
      ),
  }
  return pace
}

/** What reads the fixed step as it goes, the step clock's (`createStepClock`), so a step written
 *  live (`restep`) is the one it reads next. */
export type Pace = { readonly fixedStep: number }

/** The time a frame draws: `owed` simulated seconds past the page's step `step`. */
export type DrawnTime = Readonly<{ step: number; owed: number }>

/**
 * Where the time `time` stands between two simulated states a step apart, as everything the
 * physics draws reads it (bodies, wheels, soft bodies, the character): 0 at the earlier, never
 * before it, 1 at the newer, the newest the worker delivered, at the page's step `reached`. Past
 * 1, the state at `time` is not delivered yet: while the page waits for it (`waiting`), it is
 * drawn moved on from the newest, a ceiling of catch-up steps at most; else held on it, 1.
 */
export function along(time: DrawnTime, reached: number, step: number, waiting: boolean) {
  const alpha = time.step - reached + 1 + time.owed / step
  if (alpha < 1) return Math.max(0, alpha)
  return waiting ? Math.min(alpha, 1 + MAX_CATCH_UP_STEPS) : 1
}
