// Plays clips on the nodes under a root: what a world's loop advances each frame while an action
// plays. It reads what a clip is from `./clip.ts` rather than from the folder's barrel, so nothing
// has to reach back through one. A mixer whose playing actions ask only a weighted blend keeps the
// update it always had; one that asks a layer, a mask, root motion, a listener, a fade or a driver
// takes the update of `mixerRich.ts`, which the CDN core does not hold: what asks it are plain
// fields, read by each update, and its family's module installs it once it arrived
// (`richUpdate`), the world's frame waiting for it as for any family. Until then the core writes
// the pose that update would write whenever no layer or mask is asked (`#stepRich`), by the same
// sample (`sampleTracks`): a seek poses at once, root motion's bone held, a fade weighed; what that
// update would tell or move meanwhile is logged for it (`mixerLog.ts`). A mixer whose clocks stand
// still asks no frame: a write that changes an action's time, weight, speed, layer, mask, blend or
// root motion, or the root bone, asks one, as a node's move does.
import { rootHeldList } from './rootHeld.ts'
import type { Object3D } from '../object/object3d.ts'
import { Blends } from './blend.ts'
import { trackWidth, type Clip, type Track, type TrackBinding } from './clip.ts'
import { checkKeys } from '../fields/fieldCheck.ts'
import { sample, sampleAt } from './sample.ts'
import { CLIP_AT, FADE, GOAL, UNTIL, WEIGHED, handed } from './handOver.ts'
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
import { aloneOf, boundOf, clockOf, sampleTracks, writesOf } from './actionSlots.ts'
import { rootTakeOf } from './rootTake.ts'
import {
  advance,
  closeGroup,
  weighFaded,
  logFor,
  logOf,
  logPosed,
  moveHeld,
  openGroup,
  stepFades,
  told,
  walksClip,
} from './mixerLog.ts'
import { drop, easeTold, flush, hold } from './actionTell.ts'
import { Vector3 } from '../math/vector3.ts'
import { Quaternion } from '../math/quaternion.ts'
import { objectEdits } from '../../scene/core/nodeEdits.ts'

/** Every mixer with an action playing: what a world's loop advances each frame, in the order they
 *  began to play, each held by its root (`rootHeldList`): a closed world's scene let go takes its
 *  mixers with it; `Mixer._playing` tells one in it. */
const playing = rootHeldList((mixer: Mixer) => mixer.root)

/** Puts `mixer` at the end of `playing`, unless it is in it. */
function addPlaying(mixer: Mixer) {
  if (mixer._playing) return
  mixer._playing = true
  playing.add(mixer)
}

/** Takes `mixer` out of `playing`, the ones after it moved down: the others keep their order, as a
 *  set's would. A frame's walk is a copy (`advancing`), which this leaves as it is. */
function dropPlaying(mixer: Mixer) {
  if (!mixer._playing) return
  mixer._playing = false
  playing.delete(mixer)
}

/** The mixers `advanceMixers` walks this frame, copied first — an update may stop its own mixer —:
 *  the first `walked` of them, the slots past them kept, emptied — a list's length set back gives
 *  its room up, which the next frame would make again. `walked` is 0 while no walk is under way. */
const advancing: (Mixer | undefined)[] = []
let walked = 0

/** `Mixer.update`'s step with its mode: `seeking` writes the true pose whatever the view. */
let stepMixer: (mixer: Mixer, seconds: number, seeking: boolean) => boolean
/** Whether a mixer's next update asks the rich update (`Mixer.#asksRich`). */
let asksRichOf: (mixer: Mixer) => boolean

/** The update of a mixer that asks more than a weighted blend (`mixerRich.ts`), `seconds` long:
 *  whether a clock, a fade or a driver still moves. A mixer it leaves with nothing playing and no
 *  driver leaves the world's loop by its next update, a plain one. */
export type RichWrite = (
  mixer: Mixer,
  actions: readonly Action[],
  blends: Blends,
  seconds: number,
  seeking: boolean,
) => boolean

/** That update and its arrival: `write`, installed by its module (`mixerRich.ts`), `null` until
 *  then; `fetch`, what fetches that module — the page's family loader (`animationFamily.ts`);
 *  `asked`, whether a call or an update will need it: the world's next frame waits for its
 *  family (`frameFamilies.ts`), whose module installs it; `held`, whether the ask of a mixer is
 *  held by the world whose scene holds it, its animation off, which asks it again at its start
 *  (`modules/animation/worldAnimation.ts`) — none held without; `leave`, its close of the windows
 *  an action holds open (`actionEvents.ts`'s `leaveWindows`), which it alone opens. */
export const richUpdate: {
  write: RichWrite | null
  fetch: (() => void) | null
  asked: boolean
  held: ((mixer: Mixer) => boolean) | null
  leave: ((action: Action, back: boolean) => void) | null
} = { write: null, fetch: null, asked: false, held: null, leave: null }

/** That update asked: its module is fetched now, the next frame waits for it. */
function fetchRich() {
  richUpdate.asked = true
  richUpdate.fetch?.()
}

/** A call or an update of `mixer` will need that update: fetched now (`fetchRich`) — unless the
 *  world whose scene holds `mixer` holds the ask (`richUpdate.held`): nothing is asked then, and
 *  the mixer's next call or update, or that world's start (`askRichUnder`), asks again. */
function askRich(mixer: Mixer) {
  if (richUpdate.write || richUpdate.asked || richUpdate.held?.(mixer)) return
  fetchRich()
}

/** Whether `action` lays a layer above the base or a mask (`layer`, `bones`, `trackWeights`):
 *  what the rich update alone folds (`mixerRich.ts`). */
export const laysOver = (action: Action) =>
  action._layer !== 0 || !!action.bones || !!action.trackWeights

/** Whether `action`, playing, asks more of its mixer than a weighted blend: a layer, a mask, a walk
 *  of its clip (`walksClip`), a listener of its end or a blend out. A fade is its mixer's to tell
 *  (`Mixer._pending`): a plain update reads none of its fields. */
const asksRich = (action: Action) =>
  laysOver(action) || walksClip(action) || action.onFinished || action._blendOut >= 0

/** Closes the windows of `action`'s clip it holds open that do not hold its clock at `to` seconds
 *  of its time, going `back` there or forward — all of them for no time —, told to `onEventEnd`:
 *  through the rich update (`richUpdate.leave`), which opened them, so an action holding none asks
 *  nothing of it; `to` handed to it in place (`handOver.ts`), where `actionEvents.ts`'s
 *  `leaveWindows`, which it reaches, reads it. */
function leaveWindowsAt(action: Action, to = NaN, back = false) {
  if (!action._opened) return
  handed[UNTIL] = to
  richUpdate.leave!(action, back)
}

/** What a track named `path` writes under a mixer's `root` — `path` = `node.property[.property…]`,
 *  an empty node the root itself —: the node found by name (`getObjectByName`), the object whose
 *  field it writes and that field; `undefined` where no node under `root` bears that name, `null`
 *  where the node holds no such property. The one binding of a track, the mixer's and the glTF
 *  export's (`animationTargets.ts`). */
export function resolve(root: Object3D, path: string) {
  const [node, ...fields] = path.split('.')
  const target = node ? root.getObjectByName(node) : root
  if (!target) return undefined
  let owner = target as unknown as Record<string, unknown>
  for (const field of fields.slice(0, -1)) owner = owner?.[field] as Record<string, unknown>
  return owner ? { owner, field: fields[fields.length - 1], target } : null
}

/** One clip playing on a mixer's root. */
export class Action {
  /** What happens at the end: stop, start again, or go back. */
  loop: 'once' | 'repeat' | 'pingpong' = 'repeat'
  /** Whether the action is playing. */ playingNow = false
  /** When it starts on its mixer's timeline, in seconds: `Mixer.evaluate(t)` reads its clip at
   *  `(t − startTime) · timeScale`. */
  startTime = 0
  /** Told each event of its clip (`Clip.events`) its time passes, forward or back, with its name;
   *  a window (`ClipEvent.duration`, Unreal's notify state) as a move of its clock overlaps it
   *  while it is not open — from either side, from inside after a seek, a play from its middle or
   *  a fade in —, its close told to `onEventEnd`. An action counting for less than 1e-5 (its weight
   *  by its fade, below Unreal's `ZERO_ANIMWEIGHT_THRESH`) tells none. What an update passes is
   *  told once that update ended, its pose written: a listener that stops the action finds its
   *  move whole.
   *  @defaultValue null */
  onEvent: ((name: string, action: Action) => void) | null = null
  /** Told each window of its clip as it closes, with its name — one a move of its clock opened, as
   *  `onEvent` tells, whether one listens or not —: once a move or a seek leaves the clock outside
   *  it, or as the action stops, fades out, is paused (`playingNow` false: by its mixer's next
   *  update), is scrubbed (`Mixer.evaluate`), falls to a weight that counts for nothing — its clock
   *  moving or held — or loses its listener in a graph: Unreal's `NotifyEnd`. A close an update
   *  makes is told once it ended, with its events and laps, before its ends (`onFinished`); one a
   *  page makes — a stop, a seek, a scrub, a stop of all — before that call returns, once the
   *  actions stand where it put them: a seek's or a scrub's pose written, all of them stopped.
   *  @defaultValue null */
  onEventEnd: ((name: string, action: Action) => void) | null = null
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
  // Each field below is made with the action, `undefined` until used: every action of one shape,
  // so the update's reads of its numbers see one layout, never one per order its fields came in.
  /** @internal Its mask as `actionMask.ts` read it, typed loosely so that no internal record
   *  reaches the public types; `undefined` until read, and once a track of it binds a node. */
  _mask: object | undefined = undefined
  /** @internal Its take of its mixer's root bone (`rootTake.ts`'s `RootTake`), typed loosely
   *  as `_mask`; `undefined` until it takes root motion. */
  _root: object | undefined = undefined
  /** @internal The windows of its clip open now, each by its rank in the clip's events, its first
   *  `_opened`, in the order they opened (`actionEvents.ts`): made the first time one opens, so an
   *  action whose clip has none never makes it, and never shrunk, so neither an opening nor a close
   *  makes anything once it holds the most open at once. */
  _open: number[] | undefined = undefined
  /** @internal How many windows of its clip are open: the first of `_open`. */
  _opened = 0
  /** @internal Its clip's events as its walk reads them, three numbers an event, the clip's own
   *  (`actionEvents.ts`'s `marksOf`); `undefined` until it first walks them. */
  _marks: Float64Array | undefined = undefined
  // Its numbers, as the engine's modules read and write them each frame: plain fields, never
  // through the accessors below, each a number from the first (`handOver.ts`).
  /** @internal Its layer (`layer`). */ _layer = 0
  /** @internal Its weight (`weight`). */ _weight = 1
  /** @internal Its speed (`timeScale`). */ _timeScale = 1
  /** @internal Its time (`time`). */ _time = 0
  #blendMode: 'normal' | 'additive' = 'normal'
  #bones: readonly string[] | null = null
  #trackWeights: ArrayLike<number> | null = null
  #rootMotion = false
  /** Each track's binding, made on the first sample that finds its target. */
  private readonly bindings = new Map<Track, TrackBinding>()
  /** Each binding's track, the node it writes into and the track's place in the clip, to tell one
   *  that was destroyed or taken off the root: an array walked by its index, which makes nothing. */
  private readonly targets: { track: Track; node: Object3D; at: number }[] = []
  /** Each track whose node no name under the root bore, and the count of the scene's names and
   *  parents (`objectEdits`) it was looked up at: looked up again once a node was added, removed
   *  or renamed, never at each update — a clip naming a bone its model lacks walks no skeleton a
   *  frame. Made on the first such track. */
  #missed: Map<Track, number> | undefined
  constructor(mixer: Mixer, clip: Clip) {
    this.mixer = mixer
    this.clip = clip
  }
  /** The layer it plays in: 0, the base pose; an action of a higher layer — a montage's slot —
   *  replaces the layers under it by its weight, property by property: `under · (1 − W) + Σ wᵢ ·
   *  poseᵢ`, `W` the layer's weights summed (their mean from 1 up), as Unreal's slot lays a montage
   *  over its source pose. A number from 0 up (`RangeError` else). */
  get layer() {
    return this._layer
  }
  set layer(layer: number) {
    if (!(layer >= 0)) throw new RangeError(`A layer is a number from 0 up: ${layer}.`)
    if (layer === this._layer) return
    this._layer = layer
    if (layer) askRich(this.mixer)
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
    if (bones) askRich(this.mixer)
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
    if (weights) askRich(this.mixer)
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
    if (taken) askRich(this.mixer)
    this.mixer._wake()
  }
  /** How much this action counts, 0 to 1. A write that changes it asks its mixer a frame. */
  get weight() {
    return this._weight
  }
  set weight(weight: number) {
    handed[WEIGHED] = weight
    this._weightTo()
  }
  /** @internal Sets its weight to `handed[WEIGHED]` (`handOver.ts`), as a write of `weight` does —
   *  stored, its mixer woken, where it changes —: the engine's writes of it, a graph's each update,
   *  which hand no number to a call, and the one a page's write makes. */
  _weightTo() {
    const weight = handed[WEIGHED]
    if (weight === this._weight) return
    this._weight = weight
    this.mixer._wake()
  }
  /** Speed: 2 plays twice as fast; 0 holds the time it stands at, and asks no frame. */
  get timeScale() {
    return this._timeScale
  }
  set timeScale(scale: number) {
    if (scale === this._timeScale) return
    this._timeScale = scale
    this.mixer._wake()
  }
  /** Seconds played so far. A write that changes it asks its mixer a frame. */
  get time() {
    return this._time
  }
  set time(time: number) {
    handed[GOAL] = time
    this._timeTo()
  }
  /** @internal Sets its time to `handed[GOAL]` (`handOver.ts`), as a write of `time` does —
   *  stored, its mixer woken, where it changes —: the engine's moves of its clock, each update's,
   *  which hand no number to a call, and the one a page's write makes. */
  _timeTo() {
    const time = handed[GOAL]
    if (time === this._time) return
    this._time = time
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
    handed[FADE] = seconds
    return this.#fadeTo(1)
  }
  /** Fades out over `seconds`, linearly, then stops (`onFinished`); a stopped action stays so.
   *  A fade of no time — 0, below or `NaN` — is there at the next update, as Unreal's montage
   *  stopped with no blend. */
  fadeOut(seconds: number) {
    handed[FADE] = seconds
    return this._fadeOut()
  }
  /** @internal `fadeOut` over `handed[FADE]` seconds (`handOver.ts`): a montage's blend out its
   *  update starts (`mixerLog.ts`), which hands no number to a call. */
  _fadeOut() {
    return this.playingNow ? this.#fadeTo(0) : this
  }
  /** Fades this action out and `other` in over the same `seconds`: a cross-fade. */
  crossFadeTo(other: Action, seconds: number) {
    this.fadeOut(seconds)
    other.fadeIn(seconds)
    return this
  }
  /** Heads the fade to `to`, 0 or 1, over `handed[FADE]` seconds: none of them — 0, below or `NaN`,
   *  as Unreal's `FAlphaBlend::SetBlendTime` keeps no time below 0 —, a rate the next update ends
   *  the fade at (`stepFade`). */
  #fadeTo(to: number) {
    const seconds = handed[FADE]
    this._fadeRate = (to - this._fade) / (seconds > 0 ? seconds : 0)
    this.mixer._wake()
    askRich(this.mixer)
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
  /** What `tr`, the clip's track `at`, writes, resolved until its node goes; null while its target
   *  is not under the root — looked up by name again only once the scene's names or parents
   *  changed (`#missed`). */
  bindingOf(tr: Track, at?: number) {
    let bound = this.bindings.get(tr)
    if (bound) return bound
    const edits = objectEdits()
    if (this.#missed?.get(tr) === edits) return null
    const found = resolve(this.mixer.root, tr.name)
    if (found === undefined) (this.#missed ??= new Map()).set(tr, edits)
    if (!found) return null
    this.#missed?.delete(tr)
    const { target, ...place } = found
    const width = trackWidth(tr),
      cubic = tr.interpolation === 'cubic'
    // A number's keys checked once, as a write of its field checks them: its frames write its store.
    if (width === 1) checkKeys(place.owner, place.field, tr.values, cubic ? 1 : 0, cubic ? 3 : 1)
    const value = new Float64Array(width)
    this.bindings.set(tr, (bound = { ...place, key: 0, value }))
    this.targets.push({ track: tr, node: target, at: at ?? this.clip.tracks.indexOf(tr) })
    bound.reference = Float64Array.from(sample(tr, tr.times[0] ?? 0, bound))
    return bound
  }
  /** Starts playing; what it asks of its mixer beyond a blend is fetched now. Played again while
   *  it plays, nothing changes and no frame is asked: a page may call it at every tick. */ play() {
    if (this.playingNow) return this
    this.playingNow = true
    addPlaying(this.mixer)
    this.mixer.root._link?.pose(this.mixer.root)
    if (asksRich(this)) askRich(this.mixer)
    return this
  }
  /** Stops, and goes back to the start; a fade, a montage's blend out and the windows of its clip
   *  it held open (`onEventEnd`) end with it. */
  stop() {
    this.playingNow = false
    // Its pose is kept until a playing action writes over it: nothing to draw, no frame asked.
    this._time = 0
    this._endFade()
    leaveWindowsAt(this)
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
   *  is the pose written once it arrived, the world's next frame waiting for it. The windows of its
   *  clip it held open that do not hold `time` close (`onEventEnd`) once it stands there, its pose
   *  written: a listener's seek or stop holds. One it lands in stays open, told nothing. */
  seek(time: number) {
    const was = this.playingNow
    this.time = time
    this.playingNow = true
    stepMixer(this.mixer, 0, true)
    this.playingNow = was && this.playingNow
    leaveWindowsAt(this, time, this._timeScale < 0)
    return this
  }
  /** Where in the clip the action stands, by its loop mode. */
  clipTime() {
    clockOf(this)
    return handed[CLIP_AT]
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
  /** Its actions, in the order they were made: a list walked by its index each update, as a frame
   *  walks nothing that makes an iterator. */
  readonly #actions: Action[] = []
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
  _rich: { moved: boolean } | undefined = undefined
  /** @internal What it made while the rich update is on its way and leaves that update to walk, in
   *  the order it made it (`mixerLog.ts`'s `Log`, typed loosely as `_rich`, read by `logOf`): each
   *  update's group — its root bone, its fade outs' ends, then the stretch of each action whose
   *  clock it moved that listens or takes root motion, with its weight, its layer, its end and its
   *  loop, listeners and root motion as they stood —, and each seek's a layer or a mask waits on,
   *  the actions it posed and their times. The first rich update walks them in order (`walkLog`):
   *  each seek posed again, each update's events, ends and root motion, its moves summed, as Unreal
   *  sums its ticks'. An update that moved nothing logs nothing, a seek of the actions the seek
   *  before posed replaces it, and every other keeps its group, up to 256 groups, walked exactly;
   *  past them each folds into the last that moved the root alike, its stretches joined to those
   *  they go on from — past 4096 records to any of their action's the same way, one stretch over
   *  both —, each event and end it holds told once (`fold`). */
  _log: object | undefined = undefined
  /** @internal Whether it is among the mixers a world's loop advances (`playing`). */
  _playing = false
  /** @internal Whether it has seeks or updates logged for the rich update (`_log`), or a fade runs
   *  or holds short of all of it (`Action._fade`): what that update alone plays. Set by what makes
   *  one — a fade set, a seek or an update logged —, cleared by each update that moves the clocks
   *  and set again while one is left: one read a plain update makes for all. */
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
   *  gives its character. The first update once the update of layers, masks and root motion
   *  arrived adds the moves of the updates it missed; a seek takes none and leaves it as it stands,
   *  as Unreal's `SetPosition`. */
  readonly rootMotion: RootMotion = { position: new Vector3(), quaternion: new Quaternion() }
  /** Whether each update moves and turns `root` by the root motion it took. */
  applyRootMotion = false
  /** @internal What ticks ahead of each update (`animation.graph`), and the update each was last
   *  driven in (`mixerRich.ts`'s `MixerDriver`). */
  readonly _drivers: { _drive(seconds: number): boolean; _drove: number }[] = []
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
      this.#actions.push(action)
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
        (other === action || (other._blendOut >= 0 && other._layer === layer))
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
      this.#actions.push(ghost)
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
  /** @internal Lets go of `action`: stopped, no longer walked nor handed out by `clipAction`, its
   *  bindings dropped — what a graph or a sequence disposed does with the actions it made, so that
   *  one made again and again leaves the mixer as it found it. */
  _forget(action: Action) {
    action.stop()
    const at = this.#actions.indexOf(action)
    if (at >= 0) this.#actions.splice(at, 1)
    const ofClip = this.#clips.get(action.clip)
    if (ofClip) for (const [instance, held] of ofClip) if (held === action) ofClip.delete(instance)
    if (ofClip?.size === 0) this.#clips.delete(action.clip)
    boundOf.delete(action)
  }
  /** Stops every action; a mixer a driver holds, or whose seeks or updates logged wait for the
   *  update of layers and masks (`Action.seek`, `_log`), stays in the world's loop. The windows the
   *  stops close are held (`hold`) and told once all of them stopped (`onEventEnd`): a listener
   *  that lets an action go, plays one or stops them all again changes no list under the walk, and
   *  is undone by none of it; a throw drops them, untold, as an update's. */
  stopAll() {
    const actions = this.#actions,
      from = told.count,
      was = hold(true)
    try {
      for (let i = 0; i < actions.length; i++) actions[i].stop()
    } catch (thrown) {
      drop(from)
      throw thrown
    } finally {
      hold(was)
    }
    if (this._drivers.length === 0 && !this._pending) {
      dropPlaying(this)
      this.#resting = true
    }
    flush(from)
  }
  /** Advances every playing action by `seconds`, then writes each property the weighted blend of
   *  its actions' samples over its rest value — unless the view of its scene keeps the pose last
   *  written within half a pixel of that blend (`mixerHold.ts`): the times alone advance then.
   *  Whether a clock, a fade or a driver still moves: a mixer whose actions all stand still asks
   *  no frame. */
  update(seconds: number): boolean {
    const moving = stepMixer(this, seconds, false)
    // A page's own update ends a frame of the listeners' calls; inside a world's walk
    // (`advanceMixers`), the walk ends one, however many mixers it updates.
    if (walked === 0) easeTold()
    return moving
  }
  /**
   * Poses every playing action at `time` on the mixer's own timeline — its clip read at
   * `(time − startTime) · timeScale`, by its loop — and writes the pose now, with no clock: no
   * fade moves, no event is told, nothing advances. An action of `timeScale` 0 keeps the time it
   * holds: a pose held, a graph's, whose clocks the graph moves, or a sequence's section, whose
   * track writes its time itself (`animationTrack.ts`) and never calls this. A page's or an
   * editor's scrub of the mixer's own timeline: the windows an action it moves held open close
   * (`Action.onEventEnd`), held as `stopAll`'s are and told once the pose is written.
   */
  evaluate(time: number) {
    const actions = this.#actions,
      from = told.count,
      was = hold(true)
    try {
      for (let i = 0; i < actions.length; i++) {
        const action = actions[i]
        if (!action.playingNow || action._timeScale === 0) continue
        leaveWindowsAt(action)
        handed[GOAL] = (time - action.startTime) * action._timeScale
        action._timeTo()
      }
      stepMixer(this, 0, true)
    } catch (thrown) {
      drop(from)
      throw thrown
    } finally {
      hold(was)
    }
    flush(from)
    return this
  }
  /** @internal An action's time, weight, speed or fade was written while the mixer rested: it
   *  is walked again, and its root asks its world a frame, as a node moved does. */
  _wake() {
    if (!this.#resting) return
    this.#resting = false
    addPlaying(this)
    this.root._link?.pose(this.root)
  }
  static {
    stepMixer = (mixer, seconds, seeking) => mixer.#step(seconds, seeking)
    asksRichOf = (mixer) => mixer.#asksRich()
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
   *  update first —, a seek or an update logged waits or a fade runs (`_pending`), which that update
   *  alone plays, a playing action asks it, or one not playing holds a window of its clip open,
   *  which that update closes. */
  #asksRich() {
    if (this._drivers.length > 0 || this._rich?.moved || this._pending) return true
    const actions = this.#actions
    for (let i = 0; i < actions.length; i++) {
      const action = actions[i]
      if (action._opened || (action.playingNow && asksRich(action))) return true
    }
    return false
  }
  /**
   * The rich update; while it is on its way, a frame asked, which waits for its family, and what it
   * would walk logged for it (`_log`), so that nothing is lost: an update's fades and clocks move as
   * that update moves them (`stepFades`, `moveHeld`), what they pass — events, root motion, ends to
   * tell — logged; a seek a layer or a mask waits on keeps the actions it posed and their times, one
   * posed now too while one waits, to be posed again in order. While no playing action lays a layer
   * or a mask (`#laysPlain`), the core writes now the pose that update would, by its sample
   * (`sampleTracks`): each action at its clock, weighed by its fade, its root bone held at its
   * clip's first key when it takes root motion (`rootTakeOf`) — Unreal's root lock, part of the pose
   * (`ResetRootBoneForRootMotion`), whose move only a clock's advance takes. A seek is posed at
   * once, a stopped action keeps the pose it stood in.
   */
  #stepRich(seconds: number, seeking: boolean) {
    const write = richUpdate.write
    if (write) return write(this, this.#actions, this.#blends, seconds, seeking)
    askRich(this)
    // A frame asked, and the mixer walked by it: a seek of an idle world is posed once it arrived.
    addPlaying(this)
    this.root._link?.pose(this.root)
    // A seek posed now, while no layer or mask plays and no seek waits, is left nothing.
    const actions = this.#actions,
      plain = this.#laysPlain(),
      log = seeking && plain && !logOf(this)?.seeks ? null : logFor(this),
      head = log ? openGroup(log, this) : -1
    if (!seeking) {
      // Left to that update from now on only by what this one leaves it.
      this._pending = false
      stepFades(this, actions, seconds, log)
    }
    for (let i = 0; i < actions.length; i++) {
      const action = actions[i]
      // A seek moves no clock nor fade; an action that stopped or ended on an earlier update is
      // posed no more, one ending on this one a last time.
      if (!action.playingNow) continue
      if (log && seeking) logPosed(log, action)
      else if (log) moveHeld(log, action, seconds)
      if (!plain) continue
      action.unbindStale()
      weighFaded(action, WEIGHED)
      sampleTracks(action, this.#blends, rootTakeOf(action))
    }
    if (log) closeGroup(log, head, seeking)
    if (log && log.actions.length > 0) this._pending = true
    if (plain) this.#blends.write()
    return true
  }
  /** Whether no playing action lays a layer above the base or a mask (`laysOver`): the core then
   *  writes the pose the rich update would (`#stepRich`). */
  #laysPlain() {
    const actions = this.#actions
    for (let i = 0; i < actions.length; i++)
      if (actions[i].playingNow && laysOver(actions[i])) return false
    return true
  }
  /** Whether a playing action's clock moves. */
  #clocksMove() {
    const actions = this.#actions
    for (let i = 0; i < actions.length; i++)
      if (actions[i].playingNow && actions[i]._timeScale !== 0) return true
    return false
  }
  /** `update`'s sample, blend and write of the true pose. */
  #write(seconds: number) {
    const actions = this.#actions
    let active = false,
      only: Action | undefined,
      count = 0
    for (let i = 0; i < actions.length; i++) {
      if (!actions[i].playingNow) continue
      actions[i].unbindStale()
      if (count++ === 0) only = actions[i]
    }
    if (count === 1 && only!._weight === 1 && only!.blendMode === 'normal' && this.#alone(only!))
      return this.#updateAlone(only!, seconds)
    const blends = this.#blends
    for (let i = 0; i < actions.length; i++) {
      const action = actions[i]
      if (!action.playingNow) continue
      advance(action, seconds)
      active ||= action.playingNow
      handed[WEIGHED] = action._weight
      sampleTracks(action, blends, null)
    }
    blends.write()
    if (!active) dropPlaying(this)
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
    clockOf(action)
    const active = action.playingNow,
      time = handed[CLIP_AT],
      tracks = action.clip.tracks,
      bound = boundOf.get(action)!,
      slots = bound.slots
    const { widths, values, blends } = (bound.writes ??= writesOf(slots, tracks.length))
    for (let t = 0; t < tracks.length; t++) {
      // Written each track: a write may reach a setter that samples (`handOver.ts`).
      handed[CLIP_AT] = time
      const value = sampleAt(tracks[t], slots[t]!.binding),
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
    if (!active) dropPlaying(this)
  }
}

/** The first mixer playing on `root` itself but `other` — the one that animates a model, as
 *  Unreal's anim instance does its mesh: what a montage over the model's animation plays on (a
 *  ragdoll's get-up) —; `null` for none. */
export function playingOn(root: Object3D, other: Mixer | null = null): Mixer | null {
  for (const mixer of playing.on(root) ?? []) if (mixer !== other) return mixer
  return null
}

/** Asks the rich update where a mixer playing under `scene` needs it at its next update: what a
 *  world whose animation starts again asks ahead of its first step for the mixers whose asks it
 *  held while it was off, read from the playing ones, held weakly by their roots — a mixer the page
 *  dropped meanwhile asks nothing. Read at a switch, never per frame. */
export function askRichUnder(scene: Object3D) {
  if (richUpdate.write || richUpdate.asked) return
  if (playing.some((mixer) => hangsUnder(mixer.root, scene) && asksRichOf(mixer))) fetchRich()
}

/** Whether a mixer whose root hangs under `scene` plays: a world whose animation module starts
 *  again asks a frame then, its mixers going on from where they stood
 *  (`modules/animation/worldAnimation.ts`). Read at a switch, never per frame. */
export const mixersPlayUnder = (scene: Object3D) =>
  playing.some((mixer) => hangsUnder(mixer.root, scene))

/** Advances the mixers whose root hangs under `scene`, and the clocks of the animation banks one of
 *  whose owners it holds (`advanceBankClocks`); true while one of their clocks still moves. */
export function advanceMixers(scene: Object3D, seconds: number) {
  let active = advanceBankClocks(scene, seconds)
  // No mixer playing: no walk, nothing made. The frame of the listeners' calls ends all the same,
  // outside a walk, so the room a burst took is given back once every mixer stopped (`easeTold`); a
  // walk under way ends its own.
  if (playing.size === 0) {
    if (walked === 0) easeTold()
    return active
  }
  // From the walk found: a listener of a written pose that advances again stacks its own walk. The
  // walk is a copy: a mixer an update stops or plays is walked or not from the next frame on.
  const from = walked,
    outer = from === 0
  if (outer) holdWalk(true)
  try {
    walked = playing.copyInto(advancing, walked)
    const to = walked
    for (let i = from; i < to; i++) {
      const mixer = advancing[i]!
      // A root destroyed is gone for good: its mixer plays no more, its drivers with it.
      if (mixer.root._alive === false) {
        mixer.stopAll()
        dropPlaying(mixer)
      } else if (hangsUnder(mixer.root, scene)) active = mixer.update(seconds) || active
    }
  } finally {
    // Its slots emptied — a mixer let go is not held there — and kept for the next frame.
    advancing.fill(undefined, from, walked)
    walked = from
    if (outer) {
      holdWalk(false)
      // Ends one frame of the listeners' calls, however many dispatches its updates made.
      easeTold()
    }
  }
  return active
}
