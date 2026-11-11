// The mixer's update once one of its playing actions asks more than a weighted blend: a layer
// over the base pose (`Action.layer`, a montage's slot), a mask (`Action.bones`,
// `Action.trackWeights`), root motion (`Action.rootMotion`), a listener (`onEvent`, `onLoop`,
// `onFinished`), a fade (`fadeIn`, `fadeOut`, a montage's blend out), or a driver ticked ahead of it
// (`animation.graph`). A mixer that asks none of them never comes here (`Mixer.update`): its
// update is the one it always was. Nothing here is made per frame: the order, the layers' sums,
// the root's blends and its move are kept. The CDN core holds none of it: the animation graph's
// family carries it, and installs it (`installRich`) once it arrived — before it, a mixer that asks
// it logs what its clocks pass and its world's frame waits for it (`mixer.ts`); the ragdoll's
// family too, whose get-up plays a montage (`ragdollGetUp.ts`).
import {
  dotQuaternion,
  multiplyQuaternion,
  normalizeQuaternion,
  rotateByQuaternion,
} from '../../../../math/src/quaternion/quaternion.ts'
import { Blend, type Blends } from './blend.ts'
import { difference, sample } from './sample.ts'
import { laysOver, richUpdate, startBlendOut, stepFade, type Action, type Mixer } from './mixer.ts'
import { boundFor, sampleTracks, slotOf } from './actionSlots.ts'
import { maskOf } from './actionMask.ts'
import { moveAction, walkStretch } from './actionTime.ts'
import { composeMove, moveIntoRoot, moveOf, richClock, stillMove, type Move } from './rootMotion.ts'
import { rootTakeOf, type RootTake } from './rootTake.ts'
import type { Object3D } from '../object/object3d.ts'

/** What ticks ahead of a mixer's update and sets its actions' weights and times (`animation.graph`). */
export type MixerDriver = {
  /** @internal One tick of `seconds`, before the mixer samples: whether a clock or a fade of it
   *  moved, so that its world draws the next frame. */
  _drive(seconds: number): boolean
}

/** What a mixer keeps for this update, made once (`Mixer._rich`): its playing actions by layer,
 *  the blends a layer over the base touched this update, the blends of its root motion and the
 *  move they give, the root bone found by name. */
type RichState = {
  order: Action[]
  overs: Blend[]
  /** How many of `overs` this update touched. */ overCount: number
  held: { position: number[]; quaternion: number[] }
  position: Blend
  quaternion: Blend
  move: Move
  /** The root motion of the updates logged while this one was on its way, summed (`walkLog`), and
   *  whether there is any: what this update publishes ahead of its own. */
  logged: Move
  owes: boolean
  /** Whether the last update's root motion moved; the bone it was found for and the node. */
  moved: boolean
  boneName: string | null
  bone: Object3D | null
}

function richState(): RichState {
  const held = { position: [0, 0, 0], quaternion: [0, 0, 0, 1] }
  return {
    order: [],
    overs: [],
    overCount: 0,
    held,
    position: new Blend(held, 'position', false, 3),
    quaternion: new Blend(held, 'quaternion', true, 4),
    move: stillMove(),
    logged: stillMove(),
    owes: false,
    moved: false,
    boneName: null,
    bone: null,
  }
}

/** Has `driver` tick ahead of each update of `mixer` (`on`), or no more: the mixer stays in the
 *  world's loop while a driver holds it — brought back into it by the driver's first write of an
 *  action's speed or weight, which a graph makes as it sets its states up. */
export function driveMixer(mixer: Mixer, driver: MixerDriver, on: boolean) {
  const drivers = mixer._drivers,
    at = drivers.indexOf(driver)
  if (on && at < 0) drivers.push(driver)
  if (!on && at >= 0) drivers.splice(at, 1)
}

/** Moves each playing action's fade by `seconds` (`stepFade`), a montage's blend out started first
 *  once its time left reaches it (`startBlendOut`), a fade out's end told (`onFinished`); one still
 *  running or held short of all of it keeps the mixer on this update (`Mixer._pending`). Whether a
 *  fade still runs. */
function stepFades(mixer: Mixer, actions: ReadonlySet<Action>, seconds: number) {
  let fading = false,
    held = false
  for (const action of actions) {
    if (!action.playingNow) continue
    startBlendOut(action)
    if (action._fadeRate !== 0 && stepFade(action, seconds)) action.onFinished?.(action)
    fading ||= action._fadeRate !== 0
    held ||= action._fade !== 1
  }
  if (fading || held) mixer._pending = true
  return fading
}

/** The playing actions, the lowest layer first, in their order within a layer: an insertion into
 *  the array kept, which makes nothing. */
function ordered(order: Action[], actions: ReadonlySet<Action>) {
  order.length = 0
  for (const action of actions) {
    if (!action.playingNow) continue
    let at = order.length
    order.push(action)
    for (; at > 0 && order[at - 1].layer > action.layer; at--) order[at] = order[at - 1]
    order[at] = action
  }
  return order
}

/** The sums of the layer above the base a blend gathers this update: that layer's weighted
 *  samples and their weight, as Unreal's slot gathers its montages' poses before laying them over
 *  its source pose (`FAnimInstanceProxy::SlotEvaluatePose`). */
type Over = { layer: number; sum: Float64Array; weight: number; filled: boolean; frame: number }

/** Adds one sample of an action of `layer`, above the base, to `blend`: the layers under it summed
 *  so far are folded first (`foldOver`), then the samples of `layer`, summed, replace them by their
 *  weight. The actions come layer by layer, the lowest first (`ordered`). */
function addOver(
  state: RichState,
  blend: Blend,
  value: ArrayLike<number>,
  weight: number,
  layer: number,
) {
  const over = (blend._over ??= {
    layer: 0,
    sum: new Float64Array(blend.size),
    weight: 0,
    filled: false,
    frame: -1,
  }) as Over
  if (over.frame !== richClock.frame) {
    over.frame = richClock.frame
    over.layer = 0
    over.filled = false
    state.overs[state.overCount++] = blend
  }
  if (layer !== over.layer) {
    if (over.layer !== 0) foldOver(blend, over)
    over.layer = layer
    over.weight = 0
  }
  const sum = over.sum,
    sign = over.filled && blend.rotation && dotQuaternion(sum, value) < 0 ? -1 : 1
  for (let c = 0; c < sum.length; c++)
    sum[c] = (over.filled ? sum[c] : 0) + sign * weight * value[c]
  over.filled = true
  over.weight += weight
}

/** Folds the layer `over` sums into `blend`'s sum: the layers under it as `Blend.write` makes them
 *  — topped up by the rest, divided by their weight, a rotation made unit — weighed `1 − W`
 *  against the layer's sum, `W` its weight; a layer of weight 1 or more replaces them by its mean. */
function foldOver(blend: Blend, over: Over) {
  over.layer = 0
  if (!over.filled) return
  over.filled = false
  if (blend.weight < 1) blend.add(blend.rest, 1 - blend.weight)
  const out = blend.sum,
    sum = over.sum,
    under = blend.weight,
    weight = over.weight
  if (weight >= 1) for (let c = 0; c < out.length; c++) out[c] = sum[c] / weight
  else {
    for (let c = 0; c < out.length; c++) out[c] /= under
    if (blend.rotation) normalizeQuaternion(out)
    const sign = blend.rotation && dotQuaternion(out, sum) < 0 ? -1 : 1
    for (let c = 0; c < out.length; c++) out[c] = out[c] * (1 - weight) + sign * sum[c]
  }
  blend.weight = 1
  blend.filled = true
  blend.single = false
}

/** Folds every layer this update laid over a blend, ahead of the writes. */
function foldOvers(state: RichState) {
  for (let i = 0; i < state.overCount; i++) {
    const blend = state.overs[i]
    foldOver(blend, blend._over as Over)
  }
  state.overCount = 0
}

/**
 * Samples `action` into `blends` at its clock: each track by its mask, the root bone's tracks of
 * its root take `take` locked at its clip's first key, a layer above the base over the layers
 * under it. An action of the base with no mask is the core's sample (`sampleTracks`), which the
 * core's write while this update is on its way shares.
 */
function sampleAction(state: RichState, action: Action, blends: Blends, take: RootTake | null) {
  const weight = action.weight * action._fade,
    time = action.clipTime()
  if (!laysOver(action)) return sampleTracks(action, blends, time, weight, take)
  const layer = action.layer,
    additive = action.blendMode === 'additive',
    tracks = action.clip.tracks,
    bound = boundFor(action)
  let mask = maskOf(action)
  for (let t = 0; t < tracks.length; t++) {
    // Every track bound, masked or not: a node bound late reads the mask again (`slotOf`).
    const slot = slotOf(action, bound, t, blends)
    if (action._mask === undefined) mask = maskOf(action)
    if (!slot || (mask && mask[t] === 0)) continue
    const w = mask ? weight * mask[t] : weight,
      binding = slot.binding
    const locked = take !== null && (t === take.position || t === take.quaternion)
    const value = locked ? binding.reference! : sample(tracks[t], time, binding)
    if (additive)
      blends.addDifference(slot.blend, difference(tracks[t], value, binding.reference!), w)
    else if (layer === 0) blends.add(slot.blend, value, w)
    else addOver(state, blends.touch(slot.blend), value, Math.max(0, w), layer)
  }
}

/** The move of a take whose clock stood still this frame. */
const STILL = stillMove()

/** Adds `action`'s root move to the root's blends, counted `weight` (below 0, none), by its layer. */
function addRoot(state: RichState, action: Action, take: RootTake, weight: number) {
  const move = moveOf(take) ?? STILL,
    layer = action.layer
  weight = Math.max(0, weight)
  if (layer === 0) {
    state.position.add(move.all, weight)
    state.quaternion.add(move.turn, weight)
  } else {
    addOver(state, state.position, move.all, weight, layer)
    addOver(state, state.quaternion, move.turn, weight, layer)
  }
}

/** Writes the root motion the root's blends hold into `state.move`, seen from the root, and moves
 *  the root by it when `applyRootMotion` asks: an update's, or one logged while this one was on its
 *  way (`walkLog`). */
function blendRoot(mixer: Mixer, state: RichState) {
  const { move, held } = state
  state.position.write()
  state.quaternion.write()
  move.all.set(held.position)
  move.turn.set(held.quaternion)
  if (state.boneName !== mixer.rootBone || state.bone?._alive === false) {
    state.boneName = mixer.rootBone
    state.bone =
      mixer.rootBone === null ? null : (mixer.root.getObjectByName(mixer.rootBone) ?? null)
  }
  moveIntoRoot(move, state.bone, mixer.root)
  if (mixer.applyRootMotion) applyRoot(mixer.root, move)
}

/** Publishes this update's root motion in `mixer.rootMotion` (`blendRoot`), after the updates
 *  logged while it was on its way (`walkLog`), summed; with none `took` nor logged, a still one,
 *  once: a mixer stays on this update until it published it (`Mixer._rich`). */
function publishRoot(mixer: Mixer, state: RichState, took: boolean) {
  const { move, logged, owes } = state
  if (!took && !owes && !state.moved) return
  state.moved = took || owes
  if (took) blendRoot(mixer, state)
  else move.all.set(STILL.all)
  if (owes) {
    composeMove(logged, move.all, move.turn)
    move.all.set(logged.all)
    logged.all.set(STILL.all)
    state.owes = false
  }
  const { all, turn } = move
  mixer.rootMotion.position.set(all[0], all[1], all[2])
  mixer.rootMotion.quaternion.set(turn[0], turn[1], turn[2], turn[3])
}

/** Moves `root` by `move`, read in its own frame: its position by the move scaled and turned by
 *  it, its quaternion turned by the move's turn. */
function applyRoot(root: Object3D, { all, turn }: Move) {
  const { position: p, scale: s, quaternion: q } = root
  facing[0] = q.x
  facing[1] = q.y
  facing[2] = q.z
  facing[3] = q.w
  rotateByQuaternion(stride, facing, all[0] * s.x, all[1] * s.y, all[2] * s.z)
  p.set(p.x + stride[0], p.y + stride[1], p.z + stride[2])
  const turned = normalizeQuaternion(multiplyQuaternion(facing, facing, turn))
  q.set(turned[0], turned[1], turned[2], turned[3])
}
const facing = new Float64Array(4),
  stride = new Float64Array(3)

/** Poses again, in order, the seeks `mixer` made while this update was on its way, each with the
 *  actions it posed at their times and those alone — what another action writes, the update after
 *  rewrites —; then gives each action back its state. */
function replaySeeks(mixer: Mixer, actions: ReadonlySet<Action>, blends: Blends) {
  const seeks = mixer._seeks!,
    kept = [...actions].map((action) => [action, action.playingNow, action.time] as const)
  mixer._seeks = undefined
  for (let i = 0; i < seeks.length; i++) {
    for (const action of actions) action.playingNow = false
    for (; seeks[i] !== null; i += 2) {
      const action = seeks[i] as Action
      action.playingNow = true
      action.time = seeks[i + 1] as number
    }
    writeRich(mixer, actions, blends, 0, true)
  }
  for (const [action, playingNow, time] of kept) {
    action.playingNow = playingNow
    action.time = time
  }
}

/**
 * Walks the updates `mixer` made while this one was on its way (`Mixer._log`), in order, as they
 * would have: each one's stretches — their events and root motion —, the ends it reached told
 * after them (`onFinished`), and its root motion blended by the weights it logged, moving the root
 * (`blendRoot`) and summed into what this update publishes (`publishRoot`), as Unreal accumulates
 * each tick's root motion (`FAnimMontageInstance::Advance`).
 */
function walkLog(mixer: Mixer, state: RichState) {
  const log = mixer._log
  if (!log) return
  mixer._log = undefined
  for (let i = 0; i < log.length; i++) {
    // An update of its own: each root take's move starts again (`takeStretch`).
    richClock.frame++
    let took = false
    for (; log[i] !== null; i += 5) {
      const action = log[i] as Action,
        from = log[i + 1] as number,
        to = log[i + 2] as number,
        weight = log[i + 3] as number
      if (from !== to) walkStretch(action, from, to)
      if (log[i + 4]) action.onFinished?.(action)
      const take = weight > 0 ? rootTakeOf(action) : null
      if (!take) continue
      if (!took) {
        state.position.clear()
        state.quaternion.clear()
      }
      took = true
      addRoot(state, action, take, weight)
    }
    if (!took) continue
    foldOvers(state)
    blendRoot(mixer, state)
    composeMove(state.logged, state.move.all, state.move.turn)
    state.owes = true
  }
}

/**
 * One update of `mixer`, `seconds` long: the seeks it made while this update was on its way posed
 * again, the updates it made meanwhile walked (`walkLog`), its drivers ticked, its fades moved
 * (none of it in a seek or an `evaluate`), then each playing action, the lowest layer first,
 * advanced and sampled, the layers folded and the blends written; the root motion it took
 * published last.
 * Whether a clock, a fade or a driver still moves: an action held (`timeScale` 0), a graph on a
 * held pose, ask no frame.
 */
function writeRich(
  mixer: Mixer,
  actions: ReadonlySet<Action>,
  blends: Blends,
  seconds: number,
  seeking: boolean,
) {
  if (mixer._seeks) replaySeeks(mixer, actions, blends)
  const state = (mixer._rich ??= richState()) as RichState
  // Nothing logged nor fading, nothing read: an update's one read of what it is left (`_pending`).
  if (!seeking && mixer._pending) {
    walkLog(mixer, state)
    mixer._pending = false
  }
  richClock.frame++
  let moving = false
  if (!seeking) {
    for (let i = 0; i < mixer._drivers.length; i++)
      moving = mixer._drivers[i]._drive(seconds) || moving
    moving = stepFades(mixer, actions, seconds) || moving
  }
  let took = false
  const order = ordered(state.order, actions)
  for (let i = 0; i < order.length; i++) {
    const action = order[i]
    action.unbindStale()
    // A seek moves no clock.
    if (!seeking) moveAction(action, action.time + seconds * action.timeScale)
    moving ||= action.playingNow && action.timeScale !== 0
    const take = rootTakeOf(action)
    sampleAction(state, action, blends, take)
    if (!take) continue
    if (!took) {
      state.position.clear()
      state.quaternion.clear()
    }
    took = true
    addRoot(state, action, take, action.weight * action._fade)
  }
  foldOvers(state)
  blends.write()
  publishRoot(mixer, state, took)
  return moving
}

/** Installs this update in the mixers (`richUpdate`): what the animation graph's family does once
 *  it arrived, and a graph made. */
export function installRich() {
  richUpdate.write = writeRich
  richUpdate.asked = false
}
