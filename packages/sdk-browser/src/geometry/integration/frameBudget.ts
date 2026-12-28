import { cpuNow } from '../../diagnostic/time/stopwatch.ts'
import { MAIN_THREAD_FRAME_MS } from '../../session/engine/common.ts'

/**
 * The main thread's budget, one definition for every stage that spends it (CONTRIBUTING.md
 * §Streaming rule 4): whether one more piece of work is admitted — a stage's first always is, so a
 * piece longer than the ceiling still goes through and no stage starves, then while the clock since
 * `open`, stopped between two stages (`pause`, `resume`), is within it —, and one counted.
 *
 * A session holds ONE CLOCK PER FRAME (`EngineContext.frameBudget`, `MAIN_THREAD_FRAME_MS`), its
 * stages spending it in priority order: its frame opens it, the cells and the arrival drain spend
 * from it first (`./arrivalQueue.ts`), it pauses while the engine does its other work, the texture
 * tiles spend what is left (`../../materials/virtual/streamer/streamer.ts`). No stage opens a clock
 * of its own: their sum is the frame's main-thread share. The geometry pool's pages spend none of
 * it: a frame installs a count of them (`../residency/queue.ts`), whatever they cost. A world's
 * terrains build before the session's frame opens this clock — in the world's frame hooks — and
 * spend a clock of the same rule and share, one a world (`../../modules/terrain/terrainCode.ts`).
 *
 * Until the session's first image is shown, the share is the whole main-thread frame (`widen`,
 * `../../frame/loop/firstImage.ts`): nothing is on screen to keep smooth, every stage loads the
 * view; its own share again once that image is shown (`narrow`).
 */
export type FrameBudget = { admits(): boolean; spend(): void }
/** A budget with its clock: the frame that owns it opens it. */
export type FrameClock = ReturnType<typeof createFrameBudget>

/** How a budget reads its clock: `now` the engine's CPU clock unless a test drives it; `cost` the
 *  clock a stage's cost is timed on (`FrameClock.cost`), `now` unless the budget's stands. */
export type FrameBudgetOptions = { now?: () => number; cost?: () => number }

/** The clock a budget reads (`createFrameBudget`): what it counted since `open`, stopped between
 *  two stages (`pause`, `resume`). */
function createStageClock(now: () => number) {
  let started = 0,
    used = 0,
    running = false
  const resume = () => {
    if (running) return
    started = now()
    running = true
  }
  return {
    /** Starts the clock from nothing counted. Returns the time it read. */
    open() {
      used = 0
      running = true
      return (started = now())
    },
    /** Stops the clock; a clock already stopped stays as it is. */
    pause: () => {
      if (!running) return
      used += now() - started
      running = false
    },
    resume,
    /** What the clock counted since `open`, read once. */
    elapsed: () => used + (running ? now() - started : 0),
  }
}

export function createFrameBudget(
  ms: number,
  { now = cpuNow, cost = now }: FrameBudgetOptions = {},
) {
  let spent = 0,
    /** The frame's share now: `ms`, or wider while widened (`widen`). */
    share = ms,
    /** Where the current stage began on the clock, and the ceiling of its own it may not pass. */
    stageAt = 0,
    ceiling = Infinity
  const clock = createStageClock(now),
    { elapsed, resume } = clock
  return {
    /** Starts the clock: every piece until the next `open` shares it. Returns the time it read. */
    open() {
      spent = stageAt = 0
      ceiling = Infinity
      return clock.open()
    },
    /** Stops the clock: what runs until `resume` is not integration and spends none of it. A clock
     *  already stopped stays as it is. */
    pause: clock.pause,
    /** Runs the clock again; a running clock keeps the time it counts. */
    resume,
    /** A later stage of the frame on the same clock: it runs again and the stage's first piece is
     *  admitted, whatever the stages before it spent. `ceilingMs` is the stage's own cap within the
     *  frame's share (the host's texture-upload ceiling): it stops at whichever comes first. */
    stage(ceilingMs = Infinity) {
      spent = 0
      resume()
      stageAt = elapsed()
      ceiling = ceilingMs
    },
    /** Ms the current stage has counted so far. */
    stageMs: () => elapsed() - stageAt,
    admits() {
      if (spent === 0) return true
      const at = elapsed()
      return at < share && at - stageAt < ceiling
    },
    spend: () => void spent++,
    /** Every stage spends a share of `wideMs` from now on, never less than its own, until
     *  `narrow`: the frame's whole main-thread time while no image is shown yet. */
    widen: (wideMs: number) => void (share = Math.max(ms, wideMs)),
    /** Back to the share it was made with (`widen`). */
    narrow: () => void (share = ms),
    /** Now on the clock a stage's cost is timed on (its CPU step, its own metrics): the one the
     *  budget reads, or the CPU's where that one stands (`sessionFrameBudget`), which would time
     *  every stage 0. */
    cost,
  }
}

/** A clock that stands: no time passes within a frame read on it. */
const STANDING = () => 0

/**
 * A session's one clock a frame (`EngineContext.frameBudget`, `MAIN_THREAD_FRAME_MS`): on the CPU's
 * clock; for a world on a fixed time step (`WorldOptions.fixedTimeStep`), on one that stands, so
 * every stage admits all that arrived before the frame and none is put off for the machine's speed
 * — two runs of one sequence of frames integrate the same pieces at the same frames (#1598). Its
 * other bounds, counts and bytes, hold either way.
 */
export const sessionFrameBudget = (fixedTimeStep: number | undefined) =>
  createFrameBudget(
    MAIN_THREAD_FRAME_MS,
    fixedTimeStep === undefined ? {} : { now: STANDING, cost: cpuNow },
  )
