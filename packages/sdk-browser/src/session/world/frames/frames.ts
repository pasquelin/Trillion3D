import { joined } from '../../../../../sdk-core/src/runtime/joined.ts'
import type { FrameMetrics } from '../../../../../sdk-core/src/contracts/metrics.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { advanceAnimation, type AnimationRuns } from '../../../modules/animation/engine.ts'
import { createLoopPace } from '../../../frame/loopPace.ts'
import { createFrameGrid } from './frameGrid.ts'
import { WorldClock } from './worldClock.ts'
import { UNMEASURED } from '../../../diagnostic/world/unmeasured.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import { stampCause, type WhyRecord } from '../../../diagnostic/why/record.ts'
import type { ViewTargetEyes } from '../../../physics/session/engine.ts'

/** What the loop steps ahead of a frame: `world.controls` (`controls/controlsLoop.ts`), by the real
 *  seconds where its controller steps on them (`realTime`: a viewer's, moving while the world is
 *  paused), else the world's; its camera placed on an arm once the frame's animation and physics
 *  drew what the arm hangs from (`place`, none without an arm); the eyes of the pawn in hand, where
 *  the physics streams (`eyes`). */
type Stepped = {
  autoUpdate: boolean
  readonly realTime?: boolean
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
   *  integrated —, one running interval after a pause of the loop; 0 on the first, and while the
   *  world's clock is paused; each real second `world.clock.timeDilation` of them. */
  delta: number
  /** Real seconds since the previous frame, whatever the world's clock (Unreal's
   *  `FApp::GetDeltaTime`): the display's interval, one running interval after a pause of the loop,
   *  or the fixed time step; 0 on the first. What a page's own camera or interface steps by while the
   *  world is paused or dilated. */
  realDelta: number
  /** The world's time at the frame, in seconds (`world.clock.time`): what it lived since it began. */
  time: number
  /** How many frames the world has drawn, held ones too: its hooks' count, not an image's number
   *  (`FrameMetrics.image` is the world's number of the image this frame shows). */
  frame: number
  /** What the last frame cost: triangles, pages, timings, as the host copied them from the engine;
   *  `null` where the path does not count. */
  metrics: FrameMetrics
}

/** What a before-frame hook receives: the world's seconds the controllers just integrated, the real
 *  ones, and the world's time. The world's one object, rewritten each frame: a hook that keeps a
 *  value copies it. */
export type BeforeFrameInfo = Pick<FrameInfo, 'delta' | 'realDelta' | 'time'>

/**
 * What a page reads before the world's first frame: a host-led loop asks for the metrics right
 * after `render()`, which draws nothing until the engine is ready. No frame ran, so nothing was
 * spent, loaded or drawn: every metric key is there, the ones a frame measures `null`, the totals
 * zero — the host sample before any frame (`UNMEASURED`).
 */
export const NOT_DRAWN: Readonly<FrameMetrics> = Object.freeze({ ...UNMEASURED })

/** The slot of `FramesState.mapped`: a step's seconds, the real ones written over by the world's
 *  (`WorldClock._worldSeconds`). */
const STEP = 0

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
export function createWorldFrames(why?: WhyRecord, fixedStep?: number) {
  const state = framesState(why, fixedStep)
  const { hooks, early } = state
  return joined({
    get last() {
      return state.last
    },
    /** The world's clock (`world.clock`, `WorldClock`): its pause and dilation. */
    worldClock: state.clock,
    /** The world's time, in seconds, in its slot `[0]` (`WorldClock.time`): the real seconds the
     *  steps lived mapped by the world's clock — the clock the clips and the controllers run on, so
     *  what reads its difference between two images sees the seconds the world lived, never a pause
     *  or a hitch of the loop, nor a second of a paused world. 0 before the first step. Read only,
     *  in place (`MeasuredWorldOptions.worldClock`); written at each step (`FramesState.time`). */
    clock: state.time,
    /** The real seconds the steps lived since the world began, in its slot `[0]`: every interval
     *  they integrated, each bounded after a pause of the loop; on a fixed time step, the steps
     *  taken times the step. The image's own clock where it is the world's
     *  (`MeasuredWorldOptions.realClock`): it runs on while the world's clock is paused. 0 before
     *  the first step. Read only, in place; written at each step (`FramesState.lived`). */
    real: state.lived,
    /** The milliseconds a world's waits for stillness read (`quietNow`), in its slot `[0]`: on a
     *  fixed time step, its real ones (`real`), whatever its clock's pause and dilation — two runs of
     *  one sequence of frames take the same things as still at the same frames, a paused world's
     *  included —; none, the wall clock, for a world on it. Read only, in place, every frame
     *  (`assemblies/`); written at each step (`FramesState.quiet`). */
    quietClock: fixedStep === undefined ? undefined : state.quiet,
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
    step: (
      controls: Stepped | null,
      scene: Object3D,
      physics: Physics | null = null,
      animation?: AnimationRuns,
    ) => step(state, controls, scene, physics, animation),
    dispatch: (metrics: FrameMetrics) => dispatch(state, metrics),
    clear() {
      hooks.clear()
      early.clear()
      state.clock._dispose()
    },
  })
}

/** What a world's frames hold between two (`createWorldFrames`). */
type FramesState = {
  /** The world's clock, which maps the real seconds the steps lived to the world's. */
  clock: WorldClock
  hooks: Set<(frame: FrameInfo) => void>
  early: Set<(frame: BeforeFrameInfo) => void>
  grid: ReturnType<typeof createFrameGrid>
  /** The real seconds every step integrated so far, in its slot `[0]`
   *  (`createWorldFrames().real`). */
  lived: Float64Array
  /** Those real seconds in milliseconds, in its slot `[0]`, on a fixed time step alone
   *  (`createWorldFrames().quietClock`): what the waits for stillness read every frame, in place
   *  as `time` is read. */
  quiet: Float64Array
  /** The world's time at those real seconds, in its slot `[0]` (`createWorldFrames().clock`):
   *  written by `advance` as the steps live them (`WorldClock._worldTime`), the one place it moves —
   *  a pause, a resume or a dilation starts from the time the clock reads then (`WorldClock`), so
   *  the slot holds the clock's `time` whenever it is read. The engine reads both slots at each
   *  image in place (`MeasuredWorldOptions.worldClock`, `realClock`): a number a call returns is
   *  boxed wherever the optimiser does not inline the call, one in a typed slot is not
   *  (`docs/engine/rules-across-files.md`, "No garbage in a frame"). */
  time: Float64Array
  /** The seconds a step hands its clock and reads back (`STEP`): `advance` writes the real ones
   *  in the slot, the clock writes the world's over them, and the frames read them there, as they
   *  read `time` — a frame allocates nothing through them. */
  mapped: Float64Array
  /** The world seconds of the last step as `step` hands them to the physics, the controller (but
   *  one on the real time the clock maps apart, `handedReal`), the sequences, the clips and the
   *  early hooks. `box` held `null` first, so its field keeps a
   *  reference — the boxed store the same rules warn of, here on purpose —: the number written
   *  there is one box, read and handed as it is, where a number field is read unboxed and boxed
   *  again by each call that takes it. It is written only when the step lives other seconds than
   *  `value`, its number, compared in place: on a fixed time step, or on the display's grid while
   *  each frame spans one period, the steps repeat one number bit for bit and a frame hands it
   *  allocating nothing. */
  handed: { box: number | null; value: number }
  /** The real seconds of the last step as `step` hands them to a controller on the real time while
   *  the clock maps them to other seconds — a viewer's camera in a paused or dilated world —: one
   *  box kept as `handed` keeps the world's, for the same reason. */
  handedReal: { box: number | null; value: number }
  frame: number
  last: FrameMetrics | null
  pace: ReturnType<typeof createLoopPace>
  info: FrameInfo
  ahead: BeforeFrameInfo
  /** Whether no step was taken yet, whether one was since the last frame drawn, and the real
   *  seconds integrated since then — what the loop's pace is told and that frame's hooks' `realDelta`
   *  — and the world's: its hooks' `delta`, whatever the steps were; the real seconds of the last
   *  step alone (`real`). */
  steps: { first: boolean; taken: boolean; since: number; world: number; real: number }
  /** The record a clip advanced or a body moved is told to as a cause (`stampCause`). */
  why: WhyRecord | undefined
  /** The milliseconds each frame lives on a fixed time step; `undefined` on the wall clock. */
  fixedStep: number | undefined
  /** The steps a fixed time step has taken. */
  fixedSteps: number
}

/** A world's frames before their first step (`createWorldFrames`). The real seconds are its
 *  frames' (`frameStart`), on the display's grid while it holds one; the world's time is what its
 *  clock maps them to. */
function framesState(why: WhyRecord | undefined, fixedStep: number | undefined) {
  const state: FramesState = {
    clock: new WorldClock(() => state.lived[0]),
    hooks: new Set(),
    early: new Set(),
    grid: createFrameGrid(),
    lived: new Float64Array(1),
    quiet: new Float64Array(1),
    time: new Float64Array(1),
    mapped: new Float64Array(1),
    handed: { box: null, value: Number.NaN },
    handedReal: { box: null, value: Number.NaN },
    frame: 0,
    last: null,
    pace: createLoopPace(),
    info: { delta: 0, realDelta: 0, time: 0, frame: 0, metrics: NOT_DRAWN },
    ahead: { delta: 0, realDelta: 0, time: 0 },
    steps: { first: true, taken: false, since: 0, world: 0, real: 0 },
    why,
    fixedStep,
    fixedSteps: 0,
  }
  return state
}

/** The controllers integrate from one step to the next, so each frame's render time is lived: its
 *  real seconds (`steps.real`), and the world's its clock maps them to (`WorldClock._worldSeconds`),
 *  which it leaves in `mapped[STEP]`; the real seconds lived and the world's time move on with them
 *  (`lived`, `time`). A display frame stepped again advances nothing — on a fixed time step, every
 *  step lives the step. */
function advance(state: FramesState) {
  const { grid, pace, steps, mapped, lived, time } = state
  grid.frame()
  // The first frame of all spans nothing; one after a pause, one running interval (`loopPace.ts`):
  // a held key, a cruising camera or a playing clip never leaps over the time the loop slept. On a
  // fixed time step, each step spans the step, as the reference's `-FixedTimeStep` ticks: two runs of
  // one sequence of frames live one sequence of times.
  stepSeconds(state)
  if (!steps.first && pace.paused) grid.restart()
  const seconds = mapped[STEP]
  steps.first = false
  steps.taken = true
  steps.since += seconds
  steps.real = seconds
  // On a fixed time step, the steps taken times the step: a count, never a sum that drifts.
  if (state.fixedStep === undefined) lived[0] += seconds
  else if (seconds > 0) {
    lived[0] = (++state.fixedSteps * state.fixedStep) / 1000
    state.quiet[0] = lived[0] * 1000
  }
  state.clock._worldSeconds(mapped, STEP)
  steps.world += mapped[STEP]
  time[0] = lived[0]
  state.clock._worldTime(time, 0)
}

/** The real seconds a step spans, written in `mapped[STEP]`: none for the first of all; after it,
 *  the display's interval, bounded after a pause, or the fixed time step, whatever the display's
 *  clock. */
function stepSeconds({ steps, fixedStep, grid, pace, mapped }: FramesState) {
  if (steps.first) mapped[STEP] = 0
  else if (fixedStep !== undefined) mapped[STEP] = fixedStep / 1000
  else {
    pace.gap = grid.delta / 1000
    pace.read()
    mapped[STEP] = pace.span
  }
}

/** A frame is about to be drawn, `seconds` of the world's after the last, and the real ones of its
 *  step (`steps.real`): the early hooks run. */
function prepare(state: FramesState, seconds: number) {
  const { ahead, early } = state
  ahead.delta = seconds
  ahead.realDelta = state.steps.real
  ahead.time = state.time[0]
  for (const hook of early) hook(ahead)
}

/**
 * The work ahead of a frame, whoever leads it, in this order: the physics' time is set to the
 * frame's, the controller steps the camera unless the page took the step or leads the frame
 * (`null`) — a character it moves is drawn at that time —, the playing sequences move their head
 * and write their tracks (an animation track's clip times among them), the scene's clips advance —
 * as the world's animation module lets them (`animation`, `advanceAnimation`) —, the physics draws
 * its bodies — streaming around the pawn in hand — and is owed the same seconds, the controller
 * places a camera on an arm where they put what it hangs from — a pawn's body, a bone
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
  animation: AnimationRuns | undefined,
) {
  advance(state)
  const { handed, handedReal, steps } = state,
    world = state.mapped[STEP]
  // The box its calls are handed, made again only when the step lives other seconds (`handed`).
  if (handed.value !== world) handed.box = handed.value = world
  const seconds = handed.box!
  physics?.time(seconds)
  const stepped = controls?.autoUpdate ? controls : null
  // A controller on the real time moves while the world is paused, at the real pace whatever its
  // dilation (Unreal's `bTickEvenWhenPaused`, `bIgnoreTimeDilation`), handed the real seconds' own
  // kept box (`handedReal`). Read only where the clock maps the step to other seconds: an untouched
  // one never asks.
  if (stepped && steps.real !== world && stepped.realTime) {
    if (handedReal.value !== steps.real) handedReal.box = handedReal.value = steps.real
    stepped.update(handedReal.box!)
  } else stepped?.update(seconds)
  // Paused, the clips and sequences are posed where they stand — a page's scrub shown —, and none
  // asks for the next frame: none moves. Its animation module off, none is posed.
  const playing = advanceAnimation(animation, scene, seconds) && !state.clock.paused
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
  info.delta = steps.world
  info.realDelta = steps.since
  pace.gap = steps.since
  pace.ran()
  steps.taken = false
  steps.since = steps.world = 0
  info.time = state.time[0]
  info.frame = state.frame++
  info.metrics = state.last = metrics
  grid.refreshed(metrics.displayRefreshMs)
  for (const hook of state.hooks) hook(info)
}
