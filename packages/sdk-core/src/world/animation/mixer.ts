// Plays clips on the nodes under a root: what a world's loop advances each frame while an action
// plays. It reads what a clip is from `./clip.ts` rather than from the folder's barrel, so nothing
// has to reach back through one. A mixer whose playing actions ask only a weighted blend keeps the
// update it always had; one that asks a layer, a mask, root motion, a listener, a fade or a driver
// takes the update of `mixerRich.ts`, which the CDN core does not hold: what asks it are plain
// fields, read by each update, and its family's module installs it once it arrived
// (`richUpdate`), the world's frame waiting for it as for any family. Until then the core writes
// the pose that update would write whenever no layer or mask is asked (`#stepRich`), by the same
// sample (`sampleTracks`): a seek poses at once, root motion's bone held, a fade weighed. A mixer
// whose clocks stand still asks no frame: a write that changes an action's time, weight, speed,
// layer, mask, blend or root motion, or the root bone, asks one, as a node's move does.
import type { Object3D } from '../object/object3d.ts'
import { Blends } from './blend.ts'
import { clipTimeOf, trackWidth, type Clip, type Track, type TrackBinding } from './clip.ts'
import { sample } from './sample.ts'
import {
  HELD,
  UNRECORDED,
  WRITE,
  holdForgotten,
  holdFrame,
  holdWalk,
  holdWritten,
} from './mixerHold.ts'
import { advanceBankClocks } from './bankClock.ts'
import { hangsUnder } from '../object/hangsUnder.ts'
import { aloneOf, boundOf, sampleTracks, writesOf } from './actionSlots.ts'
import { rootTakeOf } from './rootTake.ts'
import { Vector3 } from '../math/vector3.ts'
import { Quaternion } from '../math/quaternion.ts'

/** Every mixer with an action playing: what a world's loop advances each frame. */
const playing = new Set<Mixer>()
/** The mixers `advanceMixers` walks this frame, copied first: an update may stop its own mixer. */
const advancing: Mixer[] = []

/** `Mixer.update`'s step with its mode: `seeking` writes the true pose whatever the view. */
let stepMixer: (mixer: Mixer, seconds: number, seeking: boolean) => boolean

/** The update of a mixer that asks more than a weighted blend (`mixerRich.ts`), `seconds` long:
 *  whether a clock, a fade or a driver still moves. A mixer it leaves with nothing playing and no
 *  driver leaves the world's loop by its next update, a plain one. */
export type RichWrite = (
  mixer: Mixer,
  actions: ReadonlySet<Action>,
  blends: Blends,
  seconds: number,
  seeking: boolean,
) => boolean

/** That update and its arrival: `write`, installed by its module (`mixerRich.ts`), `null` until
 *  then; `fetch`, what fetches that module — the page's family loader (`animationFamily.ts`);
 *  `asked`, whether a call or an update will need it: the world's next frame waits for its
 *  family (`frameFamilies.ts`), whose module installs it. */
export const richUpdate: {
  write: RichWrite | null
  fetch: (() => void) | null
  asked: boolean
} = { write: null, fetch: null, asked: false }

/** A call or an update will need that update: its module is fetched now, the next frame waits
 *  for it. */
function askRich() {
  if (richUpdate.write || richUpdate.asked) return
  richUpdate.asked = true
  richUpdate.fetch?.()
}

/** Whether `action` lays a layer above the base or a mask (`layer`, `bones`, `trackWeights`):
 *  what the rich update alone folds (`mixerRich.ts`). */
export const laysOver = (action: Action) => action.layer || action.bones || action.trackWeights

/** Whether `action`, playing, asks more of its mixer than a weighted blend: a layer, a mask, root
 *  motion, a listener or a blend out. A fade is its mixer's to tell (`Mixer._pending`): a plain
 *  update reads none of its fields. */
const asksRich = (action: Action) =>
  laysOver(action) ||
  action.rootMotion ||
  action.onEvent ||
  action.onLoop ||
  action.onFinished ||
  action._blendOut >= 0

/** Whether `action`'s clock moving from `from` to `to` takes it onto its end: a `'once'` action's
 *  move forward reaching its clip's end — one standing still there plays on. */
export const endsAt = (action: Action, from: number, to: number) =>
  action.loop === 'once' && to > from && to >= action.clip.duration

/** The smallest time left a blend out starts fading at: a montage of no blend out ends at its end. */
const LAST_MOMENT = 1e-6

/** Starts `action`'s blend out, a montage's (`Mixer.playMontage`), once the time left to its clock
 *  reaches it — Unreal's `FAnimMontageInstance::Advance` auto blend out, over the time left: what
 *  the rich update does ahead of each fade's step (`stepFades`), and a mixer while that update is
 *  on its way (`stepHeld`). */
export function startBlendOut(action: Action) {
  if (!(action._blendOut >= 0) || action._fadeRate < 0 || action.loop !== 'once') return
  const left = (action.clip.duration - action.time) / action.timeScale
  if (action.timeScale > 0 && left <= Math.max(action._blendOut, LAST_MOMENT))
    action.fadeOut(Math.max(left, 0))
}

/** Moves `action`'s fade by `seconds`, up to 1 or down to 0 by the sign of its rate; once it is
 *  there — at once for a rate of no time, infinite, or `NaN`, which stays where it stands —, it
 *  ends: an action faded out stops. Whether it stopped: its caller tells it (`onFinished`) — the
 *  rich update at once (`stepFades`), a mixer while that update is on its way once it arrived,
 *  after the events its clock passed before (`stepHeld`). A fade's reads and its end stay true. */
export function stepFade(action: Action, seconds: number) {
  const rate = action._fadeRate,
    fade = action._fade + rate * seconds,
    to = rate > 0 ? 1 : rate < 0 ? 0 : action._fade
  if (rate > 0 ? fade < to : fade > to) {
    action._fade = fade
    return false
  }
  action._fade = to
  action._fadeRate = 0
  if (action._fade !== 0) return false
  action.stop()
  return true
}

/** Ends `action`, a `'once'` action its clock took onto its end (`endsAt`): stopped there, its
 *  fade and blend out ended — by a clock's move (`moveAction`), which tells it (`onFinished`), and
 *  by one while the rich update is on its way (`stepHeld`), which that update tells once it
 *  arrived, after the events of the stretch that took it there (`Mixer._log`). */
export function finish(action: Action) {
  action.playingNow = false
  action._endFade()
}

/**
 * One update of `seconds` of `action`, playing, while the rich update is on its way, as that
 * update moves it (`stepFades`, `moveAction`): its montage's blend out started, its fade moved, its
 * clock moved — a `'once'` action taken onto its end ended there (`finish`) —, and what that update
 * would walk logged for it into `log` (`Mixer._log`): the stretch its clock passed, for its events
 * and root motion, with its weight; its end, by its clock or a fade out, to tell after them.
 * Whether it played through the update: posed once more, at its end for one just ended.
 */
function stepHeld(action: Action, seconds: number, log: unknown[]) {
  startBlendOut(action)
  const from = action.time
  if (action._fadeRate !== 0 && stepFade(action, seconds)) {
    if (action.onFinished) log.push(action, from, from, 0, true)
    return false
  }
  const to = (action.time = from + seconds * action.timeScale),
    ends = endsAt(action, from, to)
  if (ends) finish(action)
  if (action.onEvent || action.onLoop || action.rootMotion || (ends && action.onFinished))
    log.push(action, from, to, action.weight * action._fade, ends)
  return true
}

/** Advances `action` by `seconds`; a `'once'` action whose time moves onto its end stops,
 *  sampled one last time — one standing still at its end keeps its pose and plays on. */
function advance(action: Action, seconds: number) {
  const from = action.time
  action.time = from + seconds * action.timeScale
  if (endsAt(action, from, action.time)) action.playingNow = false
}

/** `path` = `node.property[.property…]`; an empty node is the mixer's root. */
function resolve(root: Object3D, path: string) {
  const [node, ...fields] = path.split('.')
  const target = node ? root.getObjectByName(node) : root
  let owner = target as unknown as Record<string, unknown>
  for (const field of fields.slice(0, -1)) owner = owner?.[field] as Record<string, unknown>
  return owner && target ? { owner, field: fields[fields.length - 1], target } : null
}

/** One clip playing on a mixer's root. */
export class Action {
  /** What happens at the end: stop, start again, or go back. */
  loop: 'once' | 'repeat' | 'pingpong' = 'repeat'
  /** Whether the action is playing. */ playingNow = false
  /** When it starts on its mixer's timeline, in seconds: `Mixer.evaluate(t)` reads its clip at
   *  `(t − startTime) · timeScale`. */
  startTime = 0
  /** Told each event of its clip (`Clip.events`) its time passes, forward or back, with its name. */
  onEvent: ((name: string, action: Action) => void) | null = null
  /** Told each lap its time starts again: a repeat's start, a ping-pong's turn. */
  onLoop: ((action: Action) => void) | null = null
  /** Told when it stops by itself: a `'once'` action reaching its end, or a fade out ending. */
  onFinished: ((action: Action) => void) | null = null
  /** The mixer that plays it. */ readonly mixer: Mixer
  /** The clip it plays. */ readonly clip: Clip
  /** @internal The factor its fade takes its weight by (1 with no fade), and how fast it moves, per
   *  second: up to 1 above 0, down to 0 below; 0, still; infinite, there at the next update;
   *  `NaN`, a fade of no time to where it stands. */
  _fade = 1
  /** @internal */ _fadeRate = 0
  /** @internal A montage's blend out (`Mixer.playMontage`): the seconds before its end it fades
   *  out over, 0 or more; -1, none: not a montage. */
  _blendOut = -1
  /** @internal Its mask as `actionMask.ts` read it, typed loosely so that no internal record
   *  reaches the public types; `undefined` until read, and once a track of it binds a node. */
  declare _mask: object | undefined
  /** @internal Its take of its mixer's root bone (`rootTake.ts`'s `RootTake`), typed loosely
   *  as `_mask`; `undefined` until it takes root motion. */
  declare _root: object | undefined
  #layer = 0
  #weight = 1
  #timeScale = 1
  #time = 0
  #blendMode: 'normal' | 'additive' = 'normal'
  #bones: readonly string[] | null = null
  #trackWeights: ArrayLike<number> | null = null
  #rootMotion = false
  /** Each track's binding, made on the first sample that finds its target. */
  private readonly bindings = new Map<Track, TrackBinding>()
  /** Each binding's track, the node it writes into and the track's place in the clip, to tell one
   *  that was destroyed or taken off the root: an array walked by its index, which makes nothing. */
  private readonly targets: { track: Track; node: Object3D; at: number }[] = []
  constructor(mixer: Mixer, clip: Clip) {
    this.mixer = mixer
    this.clip = clip
  }
  /** The layer it plays in: 0, the base pose; an action of a higher layer — a montage's slot —
   *  replaces the layers under it by its weight, property by property: `under · (1 − W) + Σ wᵢ ·
   *  poseᵢ`, `W` the layer's weights summed (their mean from 1 up), as Unreal's slot lays a montage
   *  over its source pose. A number from 0 up (`RangeError` else). */
  get layer() {
    return this.#layer
  }
  set layer(layer: number) {
    if (!(layer >= 0)) throw new RangeError(`A layer is a number from 0 up: ${layer}.`)
    if (layer === this.#layer) return
    this.#layer = layer
    if (layer) askRich()
    this.mixer._wake()
  }
  /** `'additive'` adds the clip's motion from its first key on top of what the other actions
   *  write — a nod over a walk —, instead of blending with them. */
  get blendMode() {
    return this.#blendMode
  }
  set blendMode(mode: 'normal' | 'additive') {
    if (mode === this.#blendMode) return
    this.#blendMode = mode
    this.mixer._wake()
  }
  /** The nodes it moves, each by name with every node under it — Unreal's branch filter of a
   *  layered blend per bone: the upper body from `'spine'`; `null`, all of them. Its tracks on any
   *  other node count 0. Read again when another array is set, not when one is written in place. */
  get bones() {
    return this.#bones
  }
  set bones(bones: readonly string[] | null) {
    if (bones === this.#bones) return
    this.#bones = bones
    if (bones) askRich()
    this.mixer._wake()
  }
  /** A weight per track of its clip, in the clip's order, taking its weight on that track — a
   *  blend mask; `null`, 1 each. Read again when another array is set, as `bones`. */
  get trackWeights() {
    return this.#trackWeights
  }
  set trackWeights(weights: ArrayLike<number> | null) {
    if (weights === this.#trackWeights) return
    this.#trackWeights = weights
    if (weights) askRich()
    this.mixer._wake()
  }
  /** Whether the motion of its mixer's root bone (`Mixer.rootBone`) is taken out of its pose —
   *  the bone held at its clip's first key — and given to the mixer (`Mixer.rootMotion`). A normal
   *  action's alone: an additive one adds none. */
  get rootMotion() {
    return this.#rootMotion
  }
  set rootMotion(taken: boolean) {
    if (taken === this.#rootMotion) return
    this.#rootMotion = taken
    if (taken) askRich()
    this.mixer._wake()
  }
  /** How much this action counts, 0 to 1. A write that changes it asks its mixer a frame. */
  get weight() {
    return this.#weight
  }
  set weight(weight: number) {
    if (weight === this.#weight) return
    this.#weight = weight
    this.mixer._wake()
  }
  /** Speed: 2 plays twice as fast; 0 holds the time it stands at, and asks no frame. */
  get timeScale() {
    return this.#timeScale
  }
  set timeScale(scale: number) {
    if (scale === this.#timeScale) return
    this.#timeScale = scale
    this.mixer._wake()
  }
  /** Seconds played so far. A write that changes it asks its mixer a frame. */
  get time() {
    return this.#time
  }
  set time(time: number) {
    if (time === this.#time) return
    this.#time = time
    this.mixer._wake()
  }
  /** Fades in over `seconds`: its weight counts from its fade's factor now — 0 for a stopped
   *  action, which starts playing — up to all of it, linearly (Unreal's montage blend in). Seconds
   *  below 0 or `NaN` are none, as Unreal's `FAlphaBlend::SetBlendTime`. */
  fadeIn(seconds: number) {
    if (!this.playingNow) {
      this._fade = 0
      this.play()
    }
    return this.#fadeTo(1, seconds)
  }
  /** Fades out over `seconds`, linearly, then stops (`onFinished`); a stopped action stays so.
   *  A fade of no time — 0, below or `NaN` — is there at the next update, as Unreal's montage
   *  stopped with no blend. */
  fadeOut(seconds: number) {
    return this.playingNow ? this.#fadeTo(0, seconds) : this
  }
  /** Fades this action out and `other` in over the same `seconds`: a cross-fade. */
  crossFadeTo(other: Action, seconds: number) {
    this.fadeOut(seconds)
    other.fadeIn(seconds)
    return this
  }
  /** Heads the fade to `to`, 0 or 1, over `seconds`: none of them — 0, below or `NaN`, as
   *  Unreal's `FAlphaBlend::SetBlendTime` keeps no time below 0 —, a rate the next update ends the
   *  fade at (`stepFade`). */
  #fadeTo(to: number, seconds: number) {
    this._fadeRate = (to - this._fade) / (seconds > 0 ? seconds : 0)
    this.mixer._wake()
    askRich()
    this.mixer._pending = true
    return this
  }
  /** Drops the bindings, and the slots made of them, whose node was destroyed or taken off
   *  the root: the next update resolves their tracks again. A target dropped takes the last one's
   *  place: their order counts for nothing. */
  unbindStale() {
    const { targets } = this,
      root = this.mixer.root
    for (let i = targets.length - 1; i >= 0; i--) {
      const { track, node, at } = targets[i]
      if (node._alive && (node === root || node.parent)) continue
      targets[i] = targets[targets.length - 1]
      targets.length--
      this.bindings.delete(track)
      const bound = boundOf.get(this)
      if (!bound) continue
      if (bound.slots[at]?.track === track) bound.slots[at] = undefined
      bound.alone = bound.writes = undefined
    }
  }
  /** @internal The node `tr`'s binding writes into, while it is bound: what its mask weighs
   *  (`actionSlots.ts`). */
  _nodeOf(tr: Track) {
    for (const target of this.targets) if (target.track === tr) return target.node
    return undefined
  }
  /** What `tr`, the clip's track `at`, writes, resolved until its node goes; null while its target is not under the root. */
  bindingOf(tr: Track, at?: number) {
    let bound = this.bindings.get(tr)
    if (bound) return bound
    const found = resolve(this.mixer.root, tr.name)
    if (!found) return null
    const { target, ...place } = found
    const value = new Float64Array(trackWidth(tr))
    this.bindings.set(tr, (bound = { ...place, key: 0, value }))
    this.targets.push({ track: tr, node: target, at: at ?? this.clip.tracks.indexOf(tr) })
    bound.reference = Float64Array.from(sample(tr, tr.times[0] ?? 0, bound))
    return bound
  }
  /** Starts playing; what it asks of its mixer beyond a blend is fetched now. */ play() {
    this.playingNow = true
    playing.add(this.mixer)
    this.mixer.root._link?.pose(this.mixer.root)
    if (asksRich(this)) askRich()
    return this
  }
  /** Stops, and goes back to the start; a fade or a montage's blend out ends with it. */
  stop() {
    this.playingNow = false
    // Its pose is kept until a playing action writes over it: nothing to draw, no frame asked.
    this.#time = 0
    this._endFade()
    return this
  }
  /** @internal Ends its fade and a montage's blend out, as a stop does and its clock taking a
   *  `'once'` action past its end (`finish`): played again, it counts in full. */
  _endFade() {
    this._fade = 1
    this._fadeRate = 0
    this._blendOut = -1
  }
  /** Poses the clip at `time` seconds now, by its loop mode, playing or not: a playing action goes
   *  on from there, a stopped one keeps the pose until a playing action of its mixer writes over it.
   *  Root motion's bone is held at its clip's first key and moves nothing (`rootMotion`), as
   *  Unreal's `SetPosition`. Only while the update of layers and masks is on its way and a playing
   *  action of the mixer lays a layer above the base or a mask (`layer`, `bones`, `trackWeights`)
   *  is the pose written once it arrived, the world's next frame waiting for it. */
  seek(time: number) {
    const was = this.playingNow
    this.time = time
    this.playingNow = true
    stepMixer(this.mixer, 0, true)
    this.playingNow = was && this.playingNow
    return this
  }
  /** Where in the clip the action stands, by its loop mode. */
  clipTime() {
    return clipTimeOf(this.clip, this.loop, this.time)
  }
}

/** The motion of a mixer's root bone its last update took out of the pose (`Action.rootMotion`):
 *  the move and the turn of that update, in the frame of the mixer's root. */
export interface RootMotion {
  /** How far the root bone moved, in the root's frame: what the root's position adds, turned by
   *  its quaternion and scaled by its scale. */
  readonly position: Vector3
  /** How the root bone turned: what the root's quaternion is multiplied by. */
  readonly quaternion: Quaternion
}

/** What `Mixer.playMontage` plays a clip with: Unreal's montage settings. */
export interface MontageOptions {
  /** The layer it plays in over the base pose (`Action.layer`), its slot: 1. */ layer?: number
  /** The bones it moves (`Action.bones`): all of them. */ bones?: readonly string[] | null
  /** Seconds it fades in over: 0.25, Unreal's; below 0 or `NaN`, none. */ blendIn?: number
  /** Seconds before its end it fades out over: 0.25, Unreal's; below 0 or `NaN`, none: it counts
   *  whole until its end. */
  blendOut?: number
  /** Its speed (`Action.timeScale`): 1. */ timeScale?: number
  /** Which action of the clip plays it (`Mixer.clipAction`). */ instance?: unknown
}

/** Plays clips on the nodes under `root`; a world's loop advances it while an action plays. */
export class Mixer {
  /** Its actions, in the order they were made. */ readonly #actions = new Set<Action>()
  /** Its actions by clip, then by instance (`clipAction`): `undefined`, the clip's own. */
  readonly #clips = new Map<Clip, Map<unknown, Action>>()
  /** Each action's earlier instances, made as a montage played again while it played (`#carryOn`). */
  readonly #ghosts = new Map<Action, Action[]>()
  /** The properties its actions write, blended each update; `#` keeps the type off the API. */
  readonly #blends = new Blends()
  /** Whether its last update moved nothing, or it plays nothing: a write of an action's time,
   *  weight or speed then asks a frame (`_wake`). */
  #resting = true
  /** @internal What the rich update keeps for it (`mixerRich.ts`'s `RichState`), typed loosely so
   *  that no internal record reaches the public types: whether its last root motion moved, which
   *  keeps the mixer on that update until a still one is published. */
  declare _rich: { moved: boolean } | undefined
  /** @internal The seeks it made meanwhile, each the actions it posed and their times, then
   *  `null`: the first rich update poses them again, in order. */
  declare _seeks: unknown[] | undefined
  /** @internal What its updates made meanwhile leave the rich update to walk, update by update:
   *  each action whose clock it moved that listens or takes root motion (`stepHeld`), the stretch
   *  its clock passed, its weight and whether it ended there (an end to tell), then `null`. The
   *  first rich update walks them in order, as the updates it missed: their events, the root motion
   *  of each blended by its weights and summed, as Unreal sums its ticks', then their ends. An
   *  update that moved nothing of it logs nothing. */
  declare _log: unknown[] | undefined
  /** @internal Whether it has updates logged for the rich update (`_log`), or a fade runs or holds
   *  short of all of it (`Action._fade`): what that update alone plays. Set by what makes one, a
   *  fade set or an update logged, and cleared by that update once none is left: one read a plain
   *  update makes for all. */
  _pending = false
  /** The node whose children it animates. */ readonly root: Object3D
  #rootBone: string | null = null
  /** The name of the node whose motion an action's root motion takes (`Action.rootMotion`) —
   *  Unreal's root bone: the one that carries the character's move, best at its feet; `null`,
   *  none. A write that changes it asks a frame. */
  get rootBone() {
    return this.#rootBone
  }
  set rootBone(name: string | null) {
    if (name === this.#rootBone) return
    this.#rootBone = name
    this._wake()
  }
  /** The root motion its last update took (`Action.rootMotion`), still when none: what a page
   *  gives its character. */
  readonly rootMotion: RootMotion = { position: new Vector3(), quaternion: new Quaternion() }
  /** Whether each update moves and turns `root` by the root motion it took. */
  applyRootMotion = false
  /** @internal What ticks ahead of each update (`animation.graph`). */
  readonly _drivers: { _drive(seconds: number): boolean }[] = []
  constructor(root: Object3D) {
    this.root = root
  }
  /** The action that plays `clip`; another for each `instance` asked — two sections of one clip
   *  at once —, made on first ask and the same after. */
  clipAction(clip: Clip, options?: { instance?: unknown }): Action {
    let ofClip = this.#clips.get(clip)
    if (!ofClip) this.#clips.set(clip, (ofClip = new Map()))
    let action = ofClip.get(options?.instance)
    if (!action) {
      ofClip.set(options?.instance, (action = new Action(this, clip)))
      this.#actions.add(action)
    }
    return action
  }
  /** Plays `clip` now. */ play(clip: Clip): Action {
    return this.clipAction(clip).play()
  }
  /**
   * Plays `clip` once from its start as Unreal plays a montage: in a layer over the base pose
   * (`layer`, its slot), on some bones only (`bones`), fading in (`blendIn`) and, `blendOut`
   * seconds before its end, out again; then it stops (`onFinished`). `action.fadeOut` stops it
   * early. As Unreal's `Montage_PlayInternal`, it is a new instance: the montages of its layer
   * blend out over its blend in, one at a time a group (`StopAllMontagesByGroupName`), and what
   * its action played goes on blending out in an action of its own (`#carryOn`).
   */
  playMontage(clip: Clip, options: MontageOptions = {}): Action {
    const action = this.clipAction(clip, options),
      layer = options.layer ?? 1,
      blendIn = options.blendIn ?? 0.25,
      blendOut = options.blendOut ?? 0.25
    for (const other of this.#actions)
      if (
        other.playingNow &&
        !(other._fadeRate < 0) &&
        (other === action || (other._blendOut >= 0 && other.layer === layer))
      )
        other.fadeOut(blendIn)
    if (action.playingNow) this.#carryOn(action)
    action.stop()
    action.layer = layer
    action.bones = options.bones ?? null
    action.loop = 'once'
    action.timeScale = options.timeScale ?? 1
    // None below 0 or `NaN`: still a montage, which the next of its layer blends out.
    action._blendOut = blendOut > 0 ? blendOut : 0
    // Blended in over no time, it counts whole at once, a seek of it too, as Unreal's montage.
    return blendIn > 0 ? action.fadeIn(blendIn) : action.play()
  }
  /**
   * Hands what `action` plays — its clip at its time, its layer, mask, weight and fade — to an
   * action of its own, which goes on with it as Unreal's earlier montage instance does while
   * `action` starts anew: a stopped one made before for it, else a new one. The earlier instance
   * tells nothing: its listeners stay with `action`.
   */
  #carryOn(action: Action) {
    let ghosts = this.#ghosts.get(action)
    if (!ghosts) this.#ghosts.set(action, (ghosts = []))
    let ghost = ghosts.find((made) => !made.playingNow)
    if (!ghost) {
      ghosts.push((ghost = new Action(this, action.clip)))
      this.#actions.add(ghost)
    }
    ghost.layer = action.layer
    ghost.bones = action.bones
    ghost.trackWeights = action.trackWeights
    ghost.blendMode = action.blendMode
    ghost.rootMotion = action.rootMotion
    ghost.loop = action.loop
    ghost.timeScale = action.timeScale
    ghost.weight = action.weight
    ghost.time = action.time
    ghost._fade = action._fade
    ghost._fadeRate = action._fadeRate
    ghost._blendOut = action._blendOut
    ghost.play()
  }
  /** @internal Lets go of `action`, as three's `uncacheAction`: stopped, no longer walked nor
   *  handed out by `clipAction`, its bindings dropped — what a graph or a sequence disposed does
   *  with the actions it made, so that one made again and again leaves the mixer as it found it. */
  _forget(action: Action) {
    action.stop()
    this.#actions.delete(action)
    const ofClip = this.#clips.get(action.clip)
    if (ofClip) for (const [instance, held] of ofClip) if (held === action) ofClip.delete(instance)
    if (ofClip?.size === 0) this.#clips.delete(action.clip)
    boundOf.delete(action)
  }
  /** Stops every action; a mixer a driver holds, or whose seeks or logged updates wait for the
   *  update of layers and masks (`Action.seek`, `_log`), stays in the world's loop. */
  stopAll() {
    for (const action of this.#actions) action.stop()
    if (this._drivers.length > 0 || this._seeks || this._pending) return
    playing.delete(this)
    this.#resting = true
  }
  /** Advances every playing action by `seconds`, then writes each property the weighted blend of
   *  its actions' samples over its rest value — unless the view of its scene keeps the pose last
   *  written within half a pixel of that blend (`mixerHold.ts`): the times alone advance then.
   *  Whether a clock, a fade or a driver still moves: a mixer whose actions all stand still asks
   *  no frame. */
  update(seconds: number): boolean {
    return stepMixer(this, seconds, false)
  }
  /**
   * Poses every playing action at `time` on the mixer's own timeline — its clip read at
   * `(time − startTime) · timeScale`, by its loop — and writes the pose now, with no clock: no
   * fade moves, no event is told, nothing advances. An action of `timeScale` 0 keeps the time it
   * holds: a pose held, a graph's, whose clocks the graph moves, or a sequence's section, whose
   * track writes its time itself (`animationTrack.ts`) and never calls this. A page's or an
   * editor's scrub of the mixer's own timeline.
   */
  evaluate(time: number) {
    for (const action of this.#actions)
      if (action.playingNow && action.timeScale !== 0)
        action.time = (time - action.startTime) * action.timeScale
    stepMixer(this, 0, true)
    return this
  }
  /** @internal An action's time, weight, speed or fade was written while the mixer rested: it
   *  is walked again, and its root asks its world a frame, as a node moved does. */
  _wake() {
    if (!this.#resting) return
    this.#resting = false
    playing.add(this)
    this.root._link?.pose(this.root)
  }
  static {
    stepMixer = (mixer, seconds, seeking) => mixer.#step(seconds, seeking)
  }
  /** `update`, in the mode of a seek or not; whether a clock, a fade or a driver still moves. */
  #step(seconds: number, seeking: boolean): boolean {
    // Its own writes during the update ask no frame of it.
    this.#resting = false
    let moving: boolean
    if (this.#asksRich()) {
      // A pose the plain update's record knows nothing of: the next plain one writes, never holds.
      holdForgotten(this)
      moving = this.#stepRich(seconds, seeking)
    } else {
      // The pose held while the view keeps it (`mixerHold.ts`), else written.
      const plan = seeking ? WRITE : holdFrame(this, this.#actions, seconds)
      if (plan !== HELD) {
        this.#write(seconds)
        if (plan !== UNRECORDED) holdWritten(this, this.#actions)
      }
      moving = this.#clocksMove()
    }
    this.#resting = !moving
    return moving
  }
  /** Whether a driver holds it, its last root motion moved — a still one is published by the rich
   *  update first —, a seek waits to be posed, an update logged waits or a fade runs (`_pending`),
   *  which that update alone plays, or a playing action asks it. */
  #asksRich() {
    if (this._drivers.length > 0 || this._rich?.moved || this._seeks || this._pending) return true
    for (const action of this.#actions) if (action.playingNow && asksRich(action)) return true
    return false
  }
  /**
   * The rich update; while it is on its way, a frame asked, which waits for its family, and the
   * update kept — its seconds, or the actions a seek posed and their times —, which the first rich
   * update plays: nothing is lost. Its clocks and fades move as that update moves them, what they
   * pass — events, root motion, ends to tell — logged for it (`stepHeld`, `_log`). While no playing
   * action lays a layer or a mask (`#laysPlain`), the core writes now the pose that update would,
   * by its sample (`sampleTracks`): each action at its clock, weighed by its fade, its root bone
   * held at its clip's first key when it takes root motion (`rootTakeOf`) — Unreal's root lock,
   * part of the pose (`ResetRootBoneForRootMotion`), whose move only a clock's advance takes. A
   * seek is posed at once, a stopped action keeps the pose it stood in.
   */
  #stepRich(seconds: number, seeking: boolean) {
    const write = richUpdate.write
    if (write) return write(this, this.#actions, this.#blends, seconds, seeking)
    askRich()
    // A frame asked, and the mixer walked by it: a seek of an idle world is posed once it arrived.
    playing.add(this)
    this.root._link?.pose(this.root)
    const plain = this.#laysPlain(),
      // A seek posed now is kept too while earlier ones wait: they are posed again in order.
      seeks = seeking && (!plain || this._seeks) ? (this._seeks ??= []) : null,
      log = seeking ? null : (this._log ??= []),
      start = log ? log.length : 0
    for (const action of this.#actions) {
      // A seek moves no clock nor fade; an action that stopped or ended on an earlier update is
      // posed no more, one ending on this one a last time.
      if (!action.playingNow || (log && !stepHeld(action, seconds, log))) continue
      if (seeks) seeks.push(action, action.time)
      if (!plain) continue
      action.unbindStale()
      const weight = action.weight * action._fade
      sampleTracks(action, this.#blends, action.clipTime(), weight, rootTakeOf(action))
    }
    seeks?.push(null)
    if (log) this.#closeLogged(log, start)
    if (plain) this.#blends.write()
    return true
  }
  /** Closes the update logged into `log` from `start` (`_log`): kept, the mixer left to the rich
   *  update (`_pending`), when a clock of it moved or an action ended; else dropped — clocks that
   *  stood still pass nothing, their weights blend no move. */
  #closeLogged(log: unknown[], start: number) {
    for (let i = start; i < log.length; i += 5)
      if (log[i + 1] !== log[i + 2] || log[i + 4]) {
        log.push(null)
        this._pending = true
        return
      }
    log.length = start
  }
  /** Whether no playing action lays a layer above the base or a mask (`laysOver`): the core then
   *  writes the pose the rich update would (`#stepRich`). */
  #laysPlain() {
    for (const action of this.#actions) if (action.playingNow && laysOver(action)) return false
    return true
  }
  /** Whether a playing action's clock moves. */
  #clocksMove() {
    for (const action of this.#actions) if (action.playingNow && action.timeScale !== 0) return true
    return false
  }
  /** `update`'s sample, blend and write of the true pose. */
  #write(seconds: number) {
    let active = false,
      only: Action | undefined,
      count = 0
    for (const action of this.#actions) {
      if (!action.playingNow) continue
      action.unbindStale()
      if (count++ === 0) only = action
    }
    if (count === 1 && only!.weight === 1 && only!.blendMode === 'normal' && this.#alone(only!))
      return this.#updateAlone(only!, seconds)
    const blends = this.#blends
    for (const action of this.#actions) {
      if (!action.playingNow) continue
      advance(action, seconds)
      active ||= action.playingNow
      sampleTracks(action, blends, action.clipTime(), action.weight, null)
    }
    blends.write()
    if (!active) playing.delete(this)
  }
  /** Whether `action`, the only one playing, at weight 1, writes each property it binds alone. */
  #alone(action: Action) {
    const bound = boundOf.get(action)
    return bound !== undefined && aloneOf(bound, action.clip.tracks)
  }
  /**
   * The update of a mixer whose only action plays at weight 1 and writes each property alone: the
   * general path's result without its blend — every track sampled, then each property set to its
   * sample in the same order (`Blend.writeAlone`).
   */
  #updateAlone(action: Action, seconds: number) {
    advance(action, seconds)
    const active = action.playingNow,
      time = action.clipTime(),
      tracks = action.clip.tracks,
      bound = boundOf.get(action)!,
      slots = bound.slots
    const { widths, values, blends } = (bound.writes ??= writesOf(slots, tracks.length))
    for (let t = 0; t < tracks.length; t++) {
      const value = sample(tracks[t], time, slots[t]!.binding),
        pose = values[t]
      if (!pose) {
        blends[t].writeAlone(value, 0)
        continue
      }
      // `Blend.writeAlone`'s value, `0 + 1 · v`, set straight into the node's pose value.
      for (let c = 0; c < widths[t]; c++) value[c] += 0
      if (widths[t] === 4) pose.set(value[0], value[1], value[2], value[3])
      else pose.set(value[0], value[1], value[2])
    }
    if (!active) playing.delete(this)
  }
}

/** The first mixer playing on `root` itself but `other` — the one that animates a model, as
 *  Unreal's anim instance does its mesh: what a montage over the model's animation plays on (a
 *  ragdoll's get-up) —; `null` for none. */
export function playingOn(root: Object3D, other: Mixer | null = null): Mixer | null {
  for (const mixer of playing) if (mixer.root === root && mixer !== other) return mixer
  return null
}

/** Advances the mixers whose root hangs under `scene`, and the clocks of the animation banks one of
 *  whose owners it holds (`advanceBankClocks`); true while one of their clocks still moves. */
export function advanceMixers(scene: Object3D, seconds: number) {
  let active = advanceBankClocks(scene, seconds)
  // No mixer playing: no walk, nothing made — a world with no clip pays nothing a frame.
  if (playing.size === 0) return active
  // From the length found: a listener of a written pose that advances again stacks its own walk.
  const from = advancing.length,
    outer = from === 0
  if (outer) holdWalk(true)
  try {
    for (const mixer of playing) advancing.push(mixer)
    const to = advancing.length
    for (let i = from; i < to; i++) {
      const mixer = advancing[i]
      // A root destroyed is gone for good: its mixer plays no more, its drivers with it.
      if (mixer.root._alive === false) {
        mixer.stopAll()
        playing.delete(mixer)
      } else if (hangsUnder(mixer.root, scene)) active = mixer.update(seconds) || active
    }
  } finally {
    advancing.length = from
    if (outer) holdWalk(false)
  }
  return active
}
