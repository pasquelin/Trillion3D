// What an animation graph is made of (`animation.graph`): its states, the ways between them and
// the parameters they read — Unreal's animation state machine (`FAnimNode_StateMachine`) with its
// sequence players and blend spaces, as plain data a file can hold.
import type { Clip } from '../clip.ts'
import type { Mixer } from '../mixer.ts'

/** A test of a parameter, all of whose kind a transition asks. */
export interface GraphCondition {
  /** The parameter it reads. */ readonly param: string
  /** How it compares the parameter with `value`. */
  readonly op: '>' | '>=' | '<' | '<=' | '==' | '!='
  /** What it compares the parameter with: a number, or a boolean (`true` counts 1). */
  readonly value: number | boolean
}

/** A clip of a blend space, at its place along the space's parameters. */
export interface GraphBlendSample {
  /** The clip. */ readonly clip: Clip
  /** Its place along the first parameter. */ readonly x: number
  /** Its place along the second parameter, in a 2D blend space. */ readonly y?: number
  /** Its own speed, taking the state's: 1. */ readonly speed?: number
}

/** A blend space: clips laid along one parameter or two, each counting by how near the reading
 *  stands — Unreal's blend space 1D and 2D. Its clips play as one: its pace is theirs blended, and
 *  each follows the one that counts most, on the sync markers they share (`Clip.markers`), else
 *  on the same fraction of its length. */
export interface GraphBlendSpace {
  /** The parameter along x. */ readonly x: string
  /** The parameter along y: a 2D blend space; omitted, 1D. */ readonly y?: string
  /** Its clips. */ readonly samples: readonly GraphBlendSample[]
}

/** One thing the body can be doing: a clip, or a blend space. */
export interface GraphState {
  /** The clip it plays — or `blend`. */ readonly clip?: Clip
  /** The blend space it plays — or `clip`. */ readonly blend?: GraphBlendSpace
  /** Whether it plays again from its start at its end: `true`; `false` holds its last pose. */
  readonly loop?: boolean
  /** Its speed: 1. */ readonly speed?: number
  /** A parameter its speed is taken by: the walk's pace kept under a body walking at the pace
   *  the page decides. */
  readonly speedFrom?: string
  /** Whether its clips take root motion (`Action.rootMotion`). */ readonly rootMotion?: boolean
  /** A sync group: entered while another state of the group counts, it starts where that state
   *  stands — on their shared markers, else at the same fraction — as Unreal resyncs a player
   *  joining its group. */
  readonly syncGroup?: string
}

/** A way from one state to another. */
export interface GraphTransition {
  /** The state it leaves; omitted, any state but `to` — Unreal's alias of every state. */
  readonly from?: string
  /** The state it enters. */ readonly to: string
  /** What it waits for: every condition true; none, nothing. */
  readonly when?: readonly GraphCondition[]
  /** Taken once the state left has `blend` seconds or less of its clip to play — Unreal's
   *  automatic rule on its sequence player —, its blend then ending with the clip. */
  readonly atEnd?: boolean
  /** The fraction of the left state's clip, 0 to 1, before which it waits: a landing played out. */
  readonly exitTime?: number
  /** Seconds the two states cross-fade over: 0.2, Unreal's. */ readonly blend?: number
  /** How the cross-fade eases: `'smooth'` (Unreal's Hermite cubic, the default) or `'linear'`. */
  readonly curve?: 'smooth' | 'linear'
  /** Lower first among the ways out of a state: 1, Unreal's priority order; equal, as listed. */
  readonly priority?: number
}

/** A body a graph reads its body parameters from: a physics body, the character's controls. */
export interface GraphBody {
  /** Its velocity, in metres per second, in the world. */
  readonly velocity:
    ArrayLike<number> | { readonly x: number; readonly y: number; readonly z: number }
  /** Whether its feet stand on a floor; omitted, always. */ readonly onGround?: boolean
}

/** A parameter's value as a graph reads it, or what reads it once an update. */
export type GraphParameter = number | boolean | (() => number | boolean)

/** An animation graph (`animation.graph`): its states, its transitions and its parameters. */
export interface GraphDefinition {
  /** Its states, by name. */ readonly states: Readonly<Record<string, GraphState>>
  /** The state it starts in: the first. */ readonly initial?: string
  /** The ways between states. */ readonly transitions?: readonly GraphTransition[]
  /** Its parameters and their first values, or what reads each once an update. */
  readonly parameters?: Readonly<Record<string, GraphParameter>>
  /** A body read once an update into five parameters: `speed` (metres a second across the
   *  ground), `forward` (along the root's +z), `strafe` (along its −x: its right as it faces +z),
   *  `verticalSpeed` and `grounded` (1 or 0). */
  readonly body?: GraphBody
  /** The layer its actions play in (`Action.layer`): 0, the base pose. */ readonly layer?: number
  /** The bones its actions move (`Action.bones`): all of them. */
  readonly bones?: readonly string[] | null
}

/** A state machine of clips and blend spaces playing on a mixer (`animation.graph`): what a page
 *  reads and drives of it. */
export interface AnimationGraph {
  /** The mixer it plays its clips on. */ readonly mixer: Mixer
  /** How much the whole graph counts, 0 to 1: its states' weights taken by it. */ weight: number
  /** Told each event (`Clip.events`) of the clip leading a state that counts, with the state: a
   *  window (`ClipEvent.duration`) as it opens (`Action.onEvent`). */
  onEvent: ((name: string, state: string) => void) | null
  /** Told each window of the clip leading a state as it closes, with the state — one opened as
   *  `onEvent` tells, whether one listens or not —: once the clock leaves it, or as its clip stops
   *  leading, its state is left or the graph disposed (`Action.onEventEnd`).
   *  @defaultValue null */
  onEventEnd: ((name: string, state: string) => void) | null
  /** Told each state entered, with the state left: once the update that entered it ended, after
   *  the events, laps and closes it passed and before its ends (`Action.onFinished`). One forced
   *  (`setState`) is told before that call returns when the page makes it; made inside an update
   *  or by a listener — a parameter's function, `onEvent`, `onEnter` —, once that update or that
   *  listener's round of calls ended. A listener that disposes the graph, stops the mixer's
   *  actions or forces a state finds the update whole.
   *  @defaultValue null */
  onEnter: ((state: string, from: string) => void) | null
  /** The state it plays: the last one entered. */ readonly state: string
  /** The value of the parameter `name`, a boolean as one (`RangeError` for one it lacks). */
  get(name: string): number | boolean
  /** Sets the parameter `name`, read by the next update (`RangeError` for one it lacks). */
  set(name: string, value: number | boolean): this
  /** How much the state `name` counts now, 0 to 1 (`RangeError` for one it lacks). */
  stateWeight(name: string): number
  /** Goes to the state `name` whatever the ways say, fading over `seconds` (0) — a script's
   *  forced state; the ways lead on from it (`RangeError` for one it lacks). Its entry is told to
   *  `onEnter` as that says. */
  setState(name: string, seconds?: number): this
  /** Stops its clips and lets go of them and of its mixer: its states play no more, and a graph
   *  made again on the mixer finds it as this one did. */
  dispose(): void
}
