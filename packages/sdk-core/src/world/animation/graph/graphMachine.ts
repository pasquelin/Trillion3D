// A GRAPH'S MACHINE: which state plays and how much each counts — Unreal's `FAnimNode_StateMachine`.
// The ways out of the current state are weighed in priority order and the first whose rule holds
// is taken, up to three a frame (`MaxTransitionsPerFrame`); each taken way pushes a cross-fade on a
// stack, and a state's weight is read off the stack (`GetStateWeight`): an interrupted fade keeps
// blending under the new one. A fade into a state that already counts is shortened by the part it
// already holds (`CalculateInverseAlpha`). The stack's entries are kept and reused.
import type { GraphParameters } from './graphParameters.ts'
import type { GraphCondition, GraphTransition } from './graphTypes.ts'
import type { StateRun } from './graphStates.ts'
import { saturate } from '../../../../../math/src/scalar/reals.ts'

/** The comparisons of a condition, by code. */
const OPS = ['>', '>=', '<', '<=', '==', '!='] as const

/** Unreal's default cross-fade, in seconds, and the most ways a frame takes. */
const BLEND = 0.2,
  MOST_A_FRAME = 3

/** A way compiled: its states by rank, its conditions as ranks, codes and values. */
export type WayRun = {
  readonly from: number
  readonly to: number
  readonly params: Int32Array
  readonly ops: Uint8Array
  readonly values: Float64Array
  readonly atEnd: boolean
  readonly exitTime: number
  readonly blend: number
  readonly smooth: boolean
  readonly priority: number
}

/** A cross-fade under way: from one state to another, its time and its eased progress. */
type Fade = {
  from: number
  to: number
  elapsed: number
  duration: number
  smooth: boolean
  alpha: number
}

/** `t` eased: Unreal's Hermite cubic (`FMath::SmoothStep`), or as it is. */
const eased = (t: number, smooth: boolean) => (smooth ? t * t * (3 - 2 * t) : t)

/** The fraction of a fade a weight already held stands for, eased back: Unreal's
 *  `FAnimationActiveTransitionEntry::CalculateInverseAlpha`. */
const unease = (t: number, smooth: boolean) =>
  smooth ? (4 / 3) * t * t * t - 2 * t * t + (5 / 3) * t : saturate(t)

/** `way` compiled against `ranks` (the states') and `parameters`. */
export function wayOf(
  way: GraphTransition,
  ranks: ReadonlyMap<string, number>,
  parameters: GraphParameters,
): WayRun {
  const state = (name: string) => {
    const rank = ranks.get(name)
    if (rank === undefined) throw new RangeError(`A transition names '${name}', which no state is.`)
    return rank
  }
  const when: readonly GraphCondition[] = way.when ?? []
  return {
    from: way.from === undefined ? -1 : state(way.from),
    to: state(way.to),
    params: Int32Array.from(when, (c) => parameters.rankOf(c.param, 'A condition')),
    ops: Uint8Array.from(when, (c) => {
      const code = OPS.indexOf(c.op)
      if (code < 0) throw new RangeError(`A condition compares by '${c.op}', which is none.`)
      return code
    }),
    values: Float64Array.from(when, (c) => +c.value),
    atEnd: way.atEnd ?? false,
    exitTime: way.exitTime ?? -1,
    blend: Math.max(0, way.blend ?? BLEND),
    smooth: (way.curve ?? 'smooth') === 'smooth',
    priority: way.priority ?? 1,
  }
}

/** Whether every condition of `way` holds. */
function holds(way: WayRun, values: Float64Array) {
  for (let i = 0; i < way.ops.length; i++) {
    const a = values[way.params[i]],
      b = way.values[i]
    const op = way.ops[i]
    const ok =
      op === 0
        ? a > b
        : op === 1
          ? a >= b
          : op === 2
            ? a < b
            : op === 3
              ? a <= b
              : op === 4
                ? a === b
                : a !== b
    if (!ok) return false
  }
  return true
}

/** The machine of a graph's states. */
export class Machine {
  /** The state it plays. */ current: number
  /** The ways out of each state, its own then the ways of any state, by priority. */
  private readonly ways: WayRun[][]
  /** The fades under way, oldest first: the first `count` of `fades`. */
  private readonly fades: Fade[] = []
  private count = 0
  /** The time adjustment of the way being taken: how much less its fade lasts. */
  private adjust = 0
  constructor(states: number, ways: WayRun[], initial: number) {
    this.current = initial
    this.ways = Array.from({ length: states }, (_, rank) =>
      ways
        .map((way, order) => ({ way, order }))
        .filter(({ way }) => way.from === rank || (way.from < 0 && way.to !== rank))
        .sort((a, b) => a.way.priority - b.way.priority || a.order - b.order)
        .map(({ way }) => way),
    )
  }
  /** How much state `rank` counts: read off the fades as Unreal's `GetStateWeight`. */
  weightOf(rank: number) {
    if (this.count === 0) return rank === this.current ? 1 : 0
    let total = 0
    for (let i = 0; i < this.count; i++) {
      const fade = this.fades[i]
      if (i > 0) total *= 1 - fade.alpha
      else if (fade.from === rank) total += 1 - fade.alpha
      if (fade.to === rank) total += fade.alpha
    }
    return saturate(total)
  }
  /** Writes each state's weight, taken by `scale`, into its `weight`: a number kept on the state,
   *  never one a call returns, which V8 would box each update. */
  weighAll(states: readonly StateRun[], scale: number) {
    for (let rank = 0; rank < states.length; rank++)
      states[rank].weight = this.weightOf(rank) * scale
  }
  /** The first way out of the current state whose rule holds, or `null`. */
  private find(states: readonly StateRun[], parameters: GraphParameters) {
    const state = states[this.current],
      ways = this.ways[this.current]
    for (let i = 0; i < ways.length; i++) {
      const way = ways[i]
      if (way.exitTime >= 0 && state.phase < way.exitTime) continue
      if (!holds(way, parameters.values)) continue
      this.adjust = 0
      if (way.atEnd) {
        const left = state.timeLeft(parameters)
        if (left > way.blend) continue
        this.adjust = way.blend - left
      }
      return way
    }
    return null
  }
  /** Takes the ways whose rules hold, at most three; `enter` hears each state entered. Whether
   *  the three were taken: a fourth may be due, which the next update takes. */
  step(
    states: readonly StateRun[],
    parameters: GraphParameters,
    enter: (to: number, from: number) => void,
  ) {
    for (let taken = 0; taken < MOST_A_FRAME; taken++) {
      const way = this.find(states, parameters)
      if (!way) return false
      this.take(way.to, way.blend - this.adjust, way.smooth, enter)
    }
    return true
  }
  /** Whether a cross-fade still runs. */
  get fading() {
    return this.count > 0
  }
  /** Fades into state `to` over `blend` seconds: pushed on the stack, shortened by the weight the
   *  state already holds; the state entered when it held none. */
  take(to: number, blend: number, smooth: boolean, enter: (to: number, from: number) => void) {
    const from = this.current,
      held = this.weightOf(to)
    const fade = (this.fades[this.count] ??= {
      from: 0,
      to: 0,
      elapsed: 0,
      duration: 0,
      smooth: true,
      alpha: 0,
    })
    this.count++
    fade.from = from
    fade.to = to
    fade.elapsed = 0
    fade.smooth = smooth
    fade.alpha = 0
    fade.duration = Math.max(0, blend) * unease(1 - held, smooth)
    this.current = to
    enter(to, from)
  }
  /** Moves the fades by `seconds`; a fade done ends every fade older than it. */
  advance(seconds: number) {
    let done = -1
    for (let i = 0; i < this.count; i++) {
      const fade = this.fades[i]
      fade.elapsed += seconds
      const t = fade.duration > 0 ? Math.min(1, fade.elapsed / fade.duration) : 1
      fade.alpha = eased(t, fade.smooth)
      if (t >= 1) done = i
    }
    if (done < 0) return
    // The fades after the last one done move down, their entries kept for reuse.
    const fades = this.fades
    for (let i = done + 1; i < this.count; i++) {
      const kept = fades[i - done - 1]
      fades[i - done - 1] = fades[i]
      fades[i] = kept
    }
    this.count -= done + 1
  }
}
