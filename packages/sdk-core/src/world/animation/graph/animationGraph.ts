// AN ANIMATION GRAPH: a state machine of clips and blend spaces driving a mixer's actions — Unreal's
// animation blueprint's state machine, whose pose the mixer blends. Each update, ahead of the
// mixer's (`MixerDriver`), the graph reads its parameters, takes the ways whose rules hold, moves
// its fades, then gives each state that counts its weight and moves its clips; the mixer then
// samples and blends them as any actions, by their layer and bones, with their root motion. Its
// code is a family of its own, fetched by the first `animation.graph`: a page with no graph loads
// none of it, and a mixer with no graph runs as it always did.
import type { Mixer } from '../mixer.ts'
import { driveMixer, installRich, type MixerDriver } from '../mixerRich.ts'
import { tellEntered, told, type Entering } from '../mixerLog.ts'
import { flush } from '../actionTell.ts'
import { GraphParameters } from './graphParameters.ts'
import { StateRun, type Hearing } from './graphStates.ts'
import { Machine, wayOf } from './graphMachine.ts'
import type { AnimationGraph, GraphDefinition } from './graphTypes.ts'

/** A state machine of clips and blend spaces playing on a mixer (`animation.graph`): the page's
 *  `AnimationGraph`, kept off the API so the class stays in its family's chunk. */
class Graph implements AnimationGraph, MixerDriver, Entering {
  /** The mixer it plays its clips on. */ readonly mixer: Mixer
  /** Told each event (`Clip.events`) of the clip leading a state that counts, with the state: a
   *  window as it opens. */
  onEvent: ((name: string, state: string) => void) | null = null
  /** Told each window of the clip leading a state as it closes, with the state — one opened as
   *  `onEvent` tells, whether one listens or not. */
  onEventEnd: ((name: string, state: string) => void) | null = null
  /** Told each state entered, with the state left: once the update that entered it ended, after
   *  the events, laps and closes it passed and before its ends (`onFinished`). One forced
   *  (`setState`) is told before that call returns when the page makes it; made inside an update
   *  or by a listener — a parameter's function, `onEvent`, `onEnter` —, once that update or that
   *  listener's round of calls ended (`flush`). A listener that disposes the graph, stops the
   *  mixer's actions or forces a state finds the update whole. */
  onEnter: ((state: string, from: string) => void) | null = null
  readonly #parameters: GraphParameters
  readonly #states: StateRun[]
  readonly #ranks = new Map<string, number>()
  readonly #machine: Machine
  /** Each state's listeners of its leader's events and windows' ends, made the first time a
   *  listener hears (`#hearingOf`): a graph nobody listens to makes none. */
  #hearings: Hearing[] | undefined
  /** Hears each state the machine enters: the state entered, in its sync group, and held for
   *  `onEnter` until the update ends (`tellEntered`), the two states as one number. */
  readonly #enter = (to: number, from: number) => {
    const state = this.#states[to]
    if (state.weight <= 0 || !state.active) state.enter(this.#groupOf(state))
    if (this.onEnter) tellEntered(this, to * this.#states.length + from)
  }
  #disposed = false
  #weight = 1
  /** @internal The update it was last driven in (`MixerDriver._drove`). */
  _drove = -1
  constructor(mixer: Mixer, definition: GraphDefinition) {
    installRich()
    this.mixer = mixer
    this.#parameters = new GraphParameters(definition)
    const names = Object.keys(definition.states)
    if (!names.length) throw new RangeError('A graph holds at least one state.')
    names.forEach((name, rank) => this.#ranks.set(name, rank))
    const instance = {}
    this.#states = names.map(
      (name) =>
        new StateRun(name, definition.states[name], mixer, definition, this.#parameters, instance),
    )
    const ways = (definition.transitions ?? []).map((way) =>
      wayOf(way, this.#ranks, this.#parameters),
    )
    this.#machine = new Machine(names.length, ways, this.#rankOf(definition.initial ?? names[0]))
    this.#states[this.#machine.current].enter(null)
    driveMixer(mixer, this, true)
  }
  /** How much the whole graph counts, 0 to 1: its states' weights taken by it. A write that
   *  changes it asks its mixer a frame. */
  get weight() {
    return this.#weight
  }
  set weight(weight: number) {
    if (weight === this.#weight) return
    this.#weight = weight
    this.mixer._wake()
  }
  /** The state it plays: the last one entered. */
  get state() {
    return this.#states[this.#machine.current].name
  }
  /** The value of the parameter `name`, a boolean as one (`RangeError` for one it lacks). */
  get(name: string) {
    return this.#parameters.valueAt(this.#parameters.rankOf(name, 'get'))
  }
  /** Sets the parameter `name`, read by the next update (`RangeError` for one it lacks); a value
   *  that changes it asks the mixer a frame. */
  set(name: string, value: number | boolean) {
    const parameters = this.#parameters,
      rank = parameters.rankOf(name, 'set')
    if (Object.is(parameters.valueAt(rank), value)) return this
    parameters.store(rank, value)
    this.mixer._wake()
    return this
  }
  /** How much the state `name` counts now, 0 to 1. */
  stateWeight(name: string) {
    return this.#machine.weightOf(this.#rankOf(name))
  }
  /** Goes to the state `name` whatever the ways say, fading over `seconds` — a script's forced
   *  state; the machine's ways lead on from it. Its entry is told as `onEnter` says. */
  setState(name: string, seconds = 0) {
    const rank = this.#rankOf(name),
      from = told.count
    this.#machine.blending = seconds
    this.#machine.take(rank, true, this.#enter)
    this.mixer._wake()
    flush(from)
    return this
  }
  /** Stops its clips and lets go of them and of its mixer (`Mixer._forget`): its states play no
   *  more, and a graph made again on the mixer finds it as this one did. */
  dispose() {
    if (this.#disposed) return
    this.#disposed = true
    for (const state of this.#states) {
      state.leave()
      for (const { action } of state.players) this.mixer._forget(action)
    }
    driveMixer(this.mixer, this, false)
  }
  /** @internal Tells `onEnter` the state entered and the one left, `pair` naming both
   *  (`#enter`); a graph disposed meanwhile tells nothing more. */
  _entered(pair: number) {
    if (this.#disposed) return
    const states = this.#states,
      count = states.length
    this.onEnter?.(states[Math.floor(pair / count)].name, states[pair % count].name)
  }
  #rankOf(name: string) {
    const rank = this.#ranks.get(name)
    if (rank === undefined) throw new RangeError(`The graph has no state '${name}'.`)
    return rank
  }
  /** The state of `state`'s sync group that counts most, other than it; `null`, none. */
  #groupOf(state: StateRun) {
    if (state.syncGroup === null) return null
    const states = this.#states
    let best: StateRun | null = null
    for (let i = 0; i < states.length; i++) {
      const other = states[i]
      if (other === state || other.syncGroup !== state.syncGroup) continue
      if (other.weight > (best === null ? 0 : best.weight)) best = other
    }
    return best
  }
  /** The listeners of the events of the clip leading the state of rank `rank`, made for every
   *  state once. */
  #hearingOf(rank: number) {
    this.#hearings ??= this.#states.map(({ name: state }) => ({
      event: (name: string) => this.onEvent?.(name, state),
      end: (name: string) => this.onEventEnd?.(name, state),
    }))
    return this.#hearings[rank]
  }
  /** @internal One update of `seconds`, ahead of the mixer's: parameters read, ways taken, fades
   *  moved, each state that counts weighed and moved, each that no longer counts let go. Whether a
   *  way was taken, a fade runs or a clock moved: a graph standing on a held pose asks no frame,
   *  and a body that moves, or a parameter set, brings the next. */
  _drive(seconds: number) {
    const parameters = this.#parameters,
      states = this.#states,
      machine = this.#machine
    parameters.read(this.mixer.root)
    // A parameter's function, the page's, may have let it go.
    if (this.#disposed) return false
    let moved = machine.step(states, parameters, this.#enter)
    machine.advance(seconds)
    moved ||= machine.fading
    machine.scale = this.#weight
    machine.weighAll(states)
    for (let rank = 0; rank < states.length; rank++) {
      const state = states[rank]
      if (state.weight > 0) {
        if (!state.active) state.enter(this.#groupOf(state))
        const hears = this.onEvent || this.onEventEnd ? this.#hearingOf(rank) : null
        moved = state.update(seconds, parameters, hears) || moved
      } else if (state.active) state.leave()
    }
    return moved
  }
}

/** A graph of `definition` playing on `mixer`: what `animation.graph` answers once its family
 *  arrived. Its states, ways and parameters are checked here, each refusal naming what it read. */
export function createGraph(mixer: Mixer, definition: GraphDefinition): AnimationGraph {
  return new Graph(mixer, definition)
}
