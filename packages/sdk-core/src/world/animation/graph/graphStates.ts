// A GRAPH'S STATES at play: each a clip or a blend space, its actions on the graph's mixer, its
// weight given by the machine (`graphMachine.ts`) and its clocks moved by the graph — Unreal's
// sequence player and blend space player inside a state. A blend space's pace is its clips' paces
// blended by their weights (Unreal's `GetAnimationLengthFromSampleData`); the clip that counts most
// leads, the others follow it on their shared sync markers (`syncMarkers.ts`), else on the same
// fraction of their length. Only the leader tells its events (Unreal's highest weighted
// animation), at the weight it plays at this update; a clip that stops leading, or a state left,
// ends the windows it held open. An update makes nothing.
import type { Action, Mixer } from '../mixer.ts'
import type { Clip } from '../clip.ts'
import { moveAction } from '../actionTime.ts'
import { endWindows } from '../actionEvents.ts'
import { CLIP_AT, GOAL, WEIGHED, handed } from '../handOver.ts'
import { clockOf } from '../actionSlots.ts'
import { blendSpaceOf, blendWeights, type BlendSpaceRun } from './blendSpace.ts'
import { markerSync, markersByTime, synced } from './syncMarkers.ts'
import type { GraphParameters } from './graphParameters.ts'
import type { GraphBlendSample, GraphDefinition, GraphState } from './graphTypes.ts'

/** Who hears the events of a state's leading clip: each event and window opened, each window
 *  closed (`Action.onEvent`, `Action.onEventEnd`). */
export type Hearing = {
  readonly event: (name: string, action: Action) => void
  readonly end: (name: string, action: Action) => void
}

/** Has `action` tell its events to `hears`, none for `null`: a change ends the windows it held open,
 *  told to the listener of their ends it had (`endWindows`). */
function listen(action: Action, hears: Hearing | null) {
  const event = hears?.event ?? null
  if (action.onEvent === event) return
  if (action._opened) endWindows(action, false, false, action.onEventEnd)
  action.onEvent = event
  action.onEventEnd = hears?.end ?? null
}

/** A clip of a state, played by an action of its own on the graph's mixer. */
type Player = {
  readonly action: Action
  readonly clip: Clip
  /** The clip's length, 1 for a clip of none. */ readonly length: number
  /** Its own speed. */ readonly speed: number
  /** The names of its sync markers. */ readonly markers: ReadonlySet<string>
}

/** The marker names a state entered lines up on, as a follower of a blend does (`shared`): those its
 *  group's leading clip and the clip entering both hold — set before each read, so nothing is made. */
const entering: { lead: ReadonlySet<string>; player: ReadonlySet<string> } = {
  lead: new Set(),
  player: new Set(),
}
const heldByBoth = (name: string) => entering.lead.has(name) && entering.player.has(name)

/** One state at play. */
export class StateRun {
  /** Its clips: one, or a blend space's. */ readonly players: Player[]
  /** Its blend space, and the parameters it reads; `null` and -1 for a clip. */
  readonly space: BlendSpaceRun | null
  readonly x: number
  readonly y: number
  /** How much each clip counts in it this update. */ readonly weights: Float64Array
  /** Whether it loops; its speed and the parameter that takes it (-1, none). */
  readonly loop: boolean
  readonly speed: number
  readonly speedFrom: number
  /** Its sync group; `null`, none. */ readonly syncGroup: string | null
  /** How much it counts this update. */ weight = 0
  /** Whether it counted last update: its clips play. */ active = false
  /** Whether it was entered since its last update: its clips stand where `enter` put them. */
  private entered = false
  /** Where its cycle stands, 0 to 1 a lap; its leading clip's rank. */
  phase = 0
  leader = 0
  /** Its speed this update (`measureSpeed`), its pace (`measurePace`) and the seconds left before
   *  its lap ends (`measureLeft`): numbers kept on the state, never ones a call returns, which V8
   *  would box where it does not inline the call (`handOver.ts`). */
  private speedNow = 0
  private paceNow = 0
  left = 0
  /** Whether the names of the leader's markers count: every clip that counts holds them. */
  readonly shared: (name: string) => boolean
  /** Its name. */ readonly name: string
  constructor(
    name: string,
    state: GraphState,
    mixer: Mixer,
    definition: GraphDefinition,
    parameters: GraphParameters,
    instance: object,
  ) {
    this.name = name
    const what = `The state '${name}'`
    const samples = state.blend?.samples ?? (state.clip ? [{ clip: state.clip, x: 0 }] : [])
    if (!samples.length) throw new RangeError(`${what} plays no clip and no blend space.`)
    this.loop = state.loop ?? true
    this.speed = state.speed ?? 1
    this.speedFrom = state.speedFrom ? parameters.rankOf(state.speedFrom, what) : -1
    this.syncGroup = state.syncGroup ?? null
    this.space = state.blend ? blendSpaceOf(samples, state.blend.y !== undefined) : null
    this.x = state.blend ? parameters.rankOf(state.blend.x, what) : -1
    this.y = state.blend?.y !== undefined ? parameters.rankOf(state.blend.y, what) : -1
    this.weights = new Float64Array(samples.length)
    this.players = samples.map((sample, rank) => {
      markersByTime(sample.clip, what)
      const action = mixer.clipAction(sample.clip, { instance: { instance, name, rank } })
      action.loop = this.loop ? 'repeat' : 'once'
      action.timeScale = 0
      action.weight = 0
      action.layer = definition.layer ?? 0
      action.bones = definition.bones ?? null
      action.rootMotion = state.rootMotion ?? false
      return {
        action,
        clip: sample.clip,
        length: sample.clip.duration > 0 ? sample.clip.duration : 1,
        speed: (sample as GraphBlendSample).speed ?? 1,
        markers: new Set((sample.clip.markers ?? []).map((m) => m.name)),
      }
    })
    this.shared = (name) => {
      for (let i = 0; i < this.players.length; i++)
        if (this.weights[i] > 0 && !this.players[i].markers.has(name)) return false
      return true
    }
  }
  /** Writes its speed this update into `speedNow`. */
  private measureSpeed(parameters: GraphParameters) {
    this.speedNow = this.speed * (this.speedFrom >= 0 ? parameters.values[this.speedFrom] : 1)
  }
  /** Writes its pace in laps a second at speed 1 into `paceNow`: its clips' blended (1 / length
   *  for a clip). */
  private measurePace() {
    let pace = 0
    for (let i = 0; i < this.players.length; i++)
      pace += (this.weights[i] * this.players[i].speed) / this.players[i].length
    this.paceNow = pace
  }
  /** Writes the seconds left before its lap ends, at its pace now, into `left`: what an automatic
   *  rule waits for. */
  measureLeft(parameters: GraphParameters) {
    this.measurePace()
    this.measureSpeed(parameters)
    const rate = this.paceNow * this.speedNow
    this.left = rate > 0 ? (1 - this.phase) / rate : Infinity
  }
  /** Enters the state from its start, or where `group`, a state of its sync group that counts,
   *  stands: on their shared markers, else at the same fraction. */
  enter(group: StateRun | null) {
    this.phase = group ? group.phase : 0
    const lead = group?.players[group.leader]
    for (let i = 0; i < this.players.length; i++) {
      const player = this.players[i]
      let onMarkers = false
      if (lead !== undefined && this.loop) {
        entering.lead = lead.markers
        entering.player = player.markers
        onMarkers = markerSync(lead.action, player.action, heldByBoth)
      }
      handed[GOAL] = onMarkers ? synced.time : this.phase * player.length
      player.action._timeTo()
    }
    this.active = this.entered = true
  }
  /** Leaves it: its clips stop where they stand, the windows they held open closed, told nothing
   *  more. */
  leave() {
    for (let i = 0; i < this.players.length; i++) {
      const { action } = this.players[i]
      action.playingNow = false
      handed[WEIGHED] = 0
      action._weightTo()
      listen(action, null)
    }
    this.active = false
  }
  /**
   * Moves its clips by `seconds` at its speed and gives each its weight in the graph, by this
   * state's `weight`: a clip by itself; a blend space by the weights at the reading of its
   * parameters, its leader at the blended pace, the others following it. `hears` hears the
   * leader's events. Whether its leader's clock moved: a pose held asks no frame.
   */
  update(seconds: number, parameters: GraphParameters, hears: Hearing | null) {
    const weight = this.weight
    this.measureSpeed(parameters)
    const speed = this.speedNow
    if (this.space) blendWeights(this.space, parameters.values, this.x, this.y, this.weights)
    else this.weights[0] = 1
    let leader = 0
    for (let i = 1; i < this.players.length; i++)
      if (this.weights[i] > this.weights[leader]) leader = i
    this.leader = leader
    // The leader alone tells, from this move on, at the weight it plays at: both set before any
    // clip moves, or a state just entered would tell nothing of its first move. Each weight and
    // time set in place (`Action._weightTo`, `_timeTo`): a setter takes its number by value.
    for (let i = 0; i < this.players.length; i++) {
      const { action } = this.players[i]
      listen(action, i === leader ? hears : null)
      handed[WEIGHED] = weight * this.weights[i]
      action._weightTo()
    }
    const lead = this.players[leader]
    // A leader that did not play last update picks the cycle up where the state stands.
    if (!lead.action.playingNow && !this.entered) {
      handed[GOAL] = this.phase * lead.length
      lead.action._timeTo()
    }
    this.entered = false
    // Whether it moved, by its phase: its clip time read in place (`clockOf`), never one a call
    // returns, which V8 would box each update.
    const was = this.phase
    this.measurePace()
    handed[GOAL] = lead.action._time + seconds * speed * this.paceNow * lead.length
    moveAction(lead.action, false)
    clockOf(lead.action)
    this.phase = handed[CLIP_AT] / lead.length
    for (let i = 0; i < this.players.length; i++) {
      const { action } = this.players[i],
        w = this.weights[i]
      if (i !== leader && w > 0) this.follow(this.players[i], lead)
      if (w <= 0) action.playingNow = false
      else if (!action.playingNow) action.play()
    }
    return this.phase !== was
  }
  /** Moves `player` to where `lead` stands: on their shared markers, else at the same fraction;
   *  by the shortest way round a lap, so the stretch it walks is the one it played. */
  private follow(player: Player, lead: Player) {
    const action = player.action
    clockOf(action)
    const now = handed[CLIP_AT],
      target =
        this.loop && markerSync(lead.action, action, this.shared)
          ? synced.time
          : this.phase * player.length
    if (!action.playingNow) {
      handed[GOAL] = target
      action._timeTo()
      return
    }
    let step = target - now
    if (this.loop && step > player.length / 2) step -= player.length
    else if (this.loop && step < -player.length / 2) step += player.length
    handed[GOAL] = action._time + step
    moveAction(action, false)
  }
}
