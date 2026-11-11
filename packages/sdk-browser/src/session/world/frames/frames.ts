import { joined } from '../../../../../sdk-core/src/runtime/joined.ts'
import type { FrameMetrics } from '../../../../../sdk-core/src/contracts/metrics.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { advanceMixers } from '../../../../../sdk-core/src/world/animation/mixer.ts'
import { advanceSequences } from '../../../../../sdk-core/src/world/animation/sequenceSteps.ts'
import { frameStart } from '../../../frame/scheduling.ts'
import { createLoopPace } from '../../../frame/loopPace.ts'
import { createFrameGrid } from './frameGrid.ts'
import { UNMEASURED } from '../../../diagnostic/world/unmeasured.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import { stampCause, type WhyRecord } from '../../../diagnostic/why/record.ts'
import type { ViewTargetEyes } from '../../../physics/session/sessionFrame.ts'

/** What the loop steps ahead of a frame: `world.controls` (`controls/controlsLoop.ts`), its camera
 *  placed on an arm once the frame's animation and physics drew what the arm hangs from (`place`,
 *  none without an arm); the eyes of the pawn in hand, where the physics streams (`eyes`). */
type Stepped = {
  autoUpdate: boolean
  update(delta: number): void
  place?: (() => void) | undefined
  eyes?: ViewTargetEyes | undefined
}
/** The world's physics as a frame runs it (`worldPhysics.ts`): its time set, then its frame. */
type Physics = { time(seconds: number): void; frame(eyes?: ViewTargetEyes): boolean }

/** What a frame hook receives: seconds since the last frame and since the world began. The
 *  world's one object, rewritten each frame: a hook that keeps a value copies it. */
export interface FrameInfo {
  /** Seconds the world advanced since the previous frame — what its clips and controllers
   *  integrated —, one running interval after a pause; 0 on the first. */
  delta: number
  /** Seconds since the world began, at the frame's time (`frameGrid.ts`). */
  time: number
  /** How many frames the world has drawn, held ones too: its hooks' count, not an image's number
   *  (`FrameMetrics.image` is the world's number of the image this frame shows). */
  frame: number
  /** What the last frame cost: triangles, pages, timings, as the host copied them from the engine;
   *  `null` where the path does not count. */
  metrics: FrameMetrics
}

/** What a before-frame hook receives: the seconds the controllers just integrated, and since the
 *  world began. The world's one object, rewritten each frame: a hook that keeps a value copies it. */
export type BeforeFrameInfo = Pick<FrameInfo, 'delta' | 'time'>

/**
 * What a page reads before the world's first frame: a host-led loop asks for the metrics right
 * after `render()`, which draws nothing until the engine is ready. No frame ran, so nothing was
 * spent, loaded or drawn: every metric key is there, the ones a frame measures `null`, the totals
 * zero — the host sample before any frame (`UNMEASURED`).
 */
export const NOT_DRAWN: Readonly<FrameMetrics> = Object.freeze({ ...UNMEASURED })

/** Adds `hook` to `hooks`; returns the function that removes it. */
function member<T>(hooks: Set<(info: T) => void>, hook: (info: T) => void) {
  hooks.add(hook)
  return () => {
    hooks.delete(hook)
  }
}

/** The per-frame hooks of a world, in the order they were added: `before` ones ahead of each
 *  drawn frame, the others after it. A clip or a body its steps moved is a cause of the image
 *  told to `why` (`world.diagnostic.why`). A world on a fixed time step (`fixedStep`, ms,
 *  `WorldOptions.fixedTimeStep`) lives that step each frame, whatever the wall clock. */
export function createWorldFrames(why?: WhyRecord, start = frameStart(), fixedStep?: number) {
  // The world's time is its frames' (`frameStart`), on the display's grid while it holds one.
  const state: FramesState = {
    hooks: new Set(),
    early: new Set(),
    grid: createFrameGrid(),
    start,
    seconds: 0,
    frame: 0,
    last: null,
    pace: createLoopPace(),
    info: { delta: 0, time: 0, frame: 0, metrics: NOT_DRAWN },
    ahead: { delta: 0, time: 0 },
    steps: { first: true, taken: false, since: 0 },
    why,
    fixedStep,
    lived: 0,
  }
  const { hooks, early } = state
  return joined({
    get last() {
      return state.last
    },
    /** The world's time, in seconds: every interval the steps integrated since the world began,
     *  each bounded after a pause (`advance`) — the clock the clips and the controllers run on, so
     *  what reads its difference between two images sees the seconds the world lived, never a
     *  pause or a hitch of the loop. On a fixed time step, the steps taken times the step. 0 before
     *  the first step. */
    clock: () => state.seconds,
    /** Seconds since the last step ahead of a frame, on the display's grid while it holds one
     *  (`frameGrid.ts`), bounded after a pause: what a controller integrates; the step is
     *  taken now. A display frame stepped again advances nothing — on a fixed time step, every step
     *  lives the step. */
    advance: () => advance(state),
    /**
     * Adds a function to run after every drawn frame.
     * @param hook - The function to run; it gets the frame's time and metrics.
     * @returns A function that stops the hook.
     */
    add: (hook: (frame: FrameInfo) => void) => member(hooks, hook),
    /**
     * Adds a function to run ahead of every drawn frame.
     * @param hook - The function to run; it gets the seconds just integrated and the world's time.
     * @returns A function that stops the hook.
     */
    before: (hook: (frame: BeforeFrameInfo) => void) => member(early, hook),
    step: (controls: Stepped | null, scene: Object3D, physics: Physics | null = null) =>
      step(state, controls, scene, physics),
    dispatch: (metrics: FrameMetrics) => dispatch(state, metrics),
    clear() {
      hooks.clear()
      early.clear()
    },
  })
}

/** What a world's frames hold between two (`createWorldFrames`). */
type FramesState = {
  hooks: Set<(frame: FrameInfo) => void>
  early: Set<(frame: BeforeFrameInfo) => void>
  grid: ReturnType<typeof createFrameGrid>
  start: number
  /** The seconds every step integrated so far (`createWorldFrames().clock`). */
  seconds: number
  frame: number
  last: FrameMetrics | null
  pace: ReturnType<typeof createLoopPace>
  info: FrameInfo
  ahead: BeforeFrameInfo
  /** Whether no step was taken yet, whether one was since the last frame drawn, and the seconds
   *  integrated since then: what that frame's hooks are told, whatever the steps were. */
  steps: { first: boolean; taken: boolean; since: number }
  /** The record a clip advanced or a body moved is told to as a cause (`stampCause`). */
  why: WhyRecord | undefined
  /** The milliseconds each frame lives on a fixed time step; `undefined` on the wall clock. */
  fixedStep: number | undefined
  /** The frames a fixed time step has lived. */
  lived: number
}

/** The controllers integrate from one step to the next, so each frame's render time is lived. */
function advance(state: FramesState) {
  const { grid, pace, steps } = state
  grid.frame(frameStart())
  // The first frame of all spans nothing; one after a pause, one running interval (`loopPace.ts`):
  // a held key, a cruising camera or a playing clip never leaps over the time the loop slept. On a
  // fixed time step, each step spans the step, as the reference's `-FixedTimeStep` ticks: two runs of
  // one sequence of frames live one sequence of times.
  const seconds = steps.first ? 0 : stepSeconds(state)
  if (!steps.first && pace.paused) grid.restart()
  steps.first = false
  steps.taken = true
  steps.since += seconds
  // On a fixed time step, the steps lived times the step: a count, never a sum that drifts.
  if (state.fixedStep === undefined) state.seconds += seconds
  else if (seconds > 0) state.seconds = (++state.lived * state.fixedStep) / 1000
  return seconds
}

/** The seconds a step after the first spans: the display's interval, bounded after a pause, or the
 *  fixed time step, whatever the display's clock. */
const stepSeconds = ({ fixedStep, grid, pace }: FramesState) =>
  fixedStep === undefined ? pace.read(grid.delta / 1000) : fixedStep / 1000

/** The world's time at the frame, in seconds: the display's grid, or on a fixed time step the steps lived. */
const timeOf = (state: FramesState) =>
  state.fixedStep === undefined ? (state.grid.time - state.start) / 1000 : state.seconds

/** A frame is about to be drawn, `seconds` after the last: the early hooks run. */
function prepare(state: FramesState, seconds: number) {
  const { ahead, early } = state
  ahead.delta = seconds
  ahead.time = timeOf(state)
  for (const hook of early) hook(ahead)
}

/**
 * The work ahead of a frame, whoever leads it, in this order: the physics' time is set to the
 * frame's, the controller steps the camera unless the page took the step or leads the frame
 * (`null`) — a character it moves is drawn at that time —, the playing sequences move their head
 * and write their tracks (an animation track's clip times among them), the scene's clips advance, the
 * physics draws its bodies — streaming around the pawn in hand — and is owed the same seconds, the
 * controller places a camera on an arm where they put what it hangs from — a pawn's body, a bone
 * —, the early hooks run. What they move is written to the engine after them, so it is drawn in
 * this frame. The physics' view — its simulated range, the ragdolls' levels of detail — reads the
 * camera the controller placed the frame before, as Unreal's physics and significance precede its
 * camera manager; its streaming reads the pawn of this frame, as Unreal's streaming source is the
 * view target's eyes, read after its camera. A clip that advanced or a body that moved is noted as
 * a cause of the image (`stampCause`).
 * @returns Whether a clip still plays or a body still moves, and asks for the next frame.
 */
function step(
  state: FramesState,
  controls: Stepped | null,
  scene: Object3D,
  physics: Physics | null,
) {
  const seconds = advance(state)
  physics?.time(seconds)
  const stepped = controls?.autoUpdate ? controls : null
  stepped?.update(seconds)
  const sequenced = advanceSequences(scene, seconds)
  const playing = advanceMixers(scene, seconds) || sequenced
  const moving = physics?.frame(controls?.eyes) ?? false
  stepped?.place?.()
  if (playing) stampCause(state.why, CAUSE.animation)
  if (moving) stampCause(state.why, CAUSE.physics)
  prepare(state, seconds)
  return playing || moving
}

/** A frame was drawn: its hooks are told the seconds the steps since the last one
 *  integrated — a frame drawn without a step takes one now — and the display's refresh the
 *  frame measured places the next on the grid. */
function dispatch(state: FramesState, metrics: FrameMetrics) {
  const { info, steps, pace, grid } = state
  if (!steps.taken) advance(state)
  info.delta = steps.since
  pace.ran(info.delta)
  steps.taken = false
  steps.since = 0
  info.time = timeOf(state)
  info.frame = state.frame++
  info.metrics = state.last = metrics
  grid.refreshed(metrics.displayRefreshMs)
  for (const hook of state.hooks) hook(info)
}
