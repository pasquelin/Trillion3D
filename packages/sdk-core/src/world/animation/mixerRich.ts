// The mixer's update once one of its playing actions asks more than a weighted blend: a layer
// over the base pose (`Action.layer`, a montage's slot), a mask (`Action.bones`,
// `Action.trackWeights`), root motion (`Action.rootMotion`), a listener (`onEvent`, `onLoop`,
// `onFinished`), a fade (`fadeIn`, `fadeOut`, a montage's blend out), or a driver ticked ahead of it
// (`animation.graph`). A mixer that asks none of them never comes here (`Mixer.update`): its
// update is the one it always was. Nothing here is made per frame: the order, the layers' sums,
// the root's blends and its move are kept. The CDN core holds none of it: the animation graph's
// family carries it, and installs it (`installRich`) once it arrived — before it, a mixer that asks
// it keeps its seconds and its world's frame waits for it (`mixer.ts`); the ragdoll's family too,
// whose get-up plays a montage (`ragdollGetUp.ts`).
import {
  dotQuaternion,
  multiplyQuaternion,
  normalizeQuaternion,
  rotateByQuaternion,
} from '../../../../math/src/quaternion/quaternion.ts'
import { Blend, type Blends } from './blend.ts'
import { difference, sample } from './sample.ts'
import { richUpdate, stepFade, type Action, type Mixer } from './mixer.ts'
import { boundFor, slotOf } from './actionSlots.ts'
import { maskOf } from './actionMask.ts'
import { moveAction } from './actionTime.ts'
import {
  moveIntoRoot,
  richClock,
  rootTakeOf,
  stillMove,
  type Move,
  type RootTake,
} from './rootMotion.ts'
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

/** The smallest time left a blend out starts fading at: a montage of no blend out ends at its end. */
const LAST_MOMENT = 1e-6

/** Moves each playing action's fade by `seconds` (`stepFade`), and starts a montage's blend out
 *  once its time left reaches it — Unreal's `FAnimMontageInstance::Advance` auto blend out, over
 *  the time left. Whether a fade still runs. */
function stepFades(actions: ReadonlySet<Action>, seconds: number) {
  let fading = false
  for (const action of actions) {
    if (!action.playingNow) continue
    if (action._blendOut >= 0 && !(action._fadeRate < 0) && action.loop === 'once') {
      const left = (action.clip.duration - action.time) / action.timeScale
      if (action.timeScale > 0 && left <= Math.max(action._blendOut, LAST_MOMENT))
        action.fadeOut(Math.max(left, 0))
    }
    if (action._fadeRate !== 0) stepFade(action, seconds)
    fading ||= action._fadeRate !== 0
  }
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
 * Samples `action` into `blends`: each track by its mask, the root bone's tracks of an action that
 * takes root motion locked at its clip's first key, a layer above the base over the layers under
 * it. Answers the action's root take, when it has one.
 */
function sampleAction(state: RichState, action: Action, blends: Blends): RootTake | null {
  const weight = action.weight * action._fade,
    layer = action.layer,
    additive = action.blendMode === 'additive',
    time = action.clipTime(),
    tracks = action.clip.tracks,
    bound = boundFor(action),
    take = action.rootMotion && !additive ? rootTakeOf(action) : null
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
  return take
}

/** The move of `take` this frame, or none when its clock stood still. */
const STILL = stillMove()

/** Adds `action`'s root move to the root's blends, by its weight and layer. */
function addRoot(state: RichState, action: Action, take: RootTake) {
  const move = take.frame === richClock.frame ? take.move : STILL,
    weight = Math.max(0, action.weight * action._fade),
    layer = action.layer
  if (layer === 0) {
    state.position.add(move.all, weight)
    state.quaternion.add(move.turn, weight)
  } else {
    addOver(state, state.position, move.all, weight, layer)
    addOver(state, state.quaternion, move.turn, weight, layer)
  }
}

/** Writes the root motion the root's blends hold into `mixer.rootMotion`, seen from the root, and
 *  moves the root by it when `applyRootMotion` asks; with none `took`, a still one, once: a mixer
 *  stays on this update until it published it (`Mixer._rich`). */
function publishRoot(mixer: Mixer, state: RichState, took: boolean) {
  if (!took && !state.moved) return
  state.moved = took
  const { move, held } = state
  if (took) {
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
  } else move.all.set(STILL.all)
  const { all, turn } = move
  mixer.rootMotion.position.set(all[0], all[1], all[2])
  mixer.rootMotion.quaternion.set(turn[0], turn[1], turn[2], turn[3])
  if (took && mixer.applyRootMotion) applyRoot(mixer.root, move)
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
    kept = [...actions].map(
      (action) => [action, action.playingNow, action.time, action._owed] as const,
    )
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
  for (const [action, playingNow, time, owed] of kept) {
    action.playingNow = playingNow
    action.time = time
    action._owed = owed
  }
}

/**
 * One update of `mixer`, `seconds` long: the seeks it made while this update was on its way posed
 * again, its drivers ticked, its fades moved (neither in a seek or an `evaluate`), then each
 * playing action, the lowest layer first, advanced — by `seconds` and the move it is owed
 * (`Action._owed`) — and sampled, the layers folded and the blends written; the root motion it
 * took published last. Whether a clock, a fade or a driver still moves: an action held
 * (`timeScale` 0), a graph on a held pose, ask no frame.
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
  richClock.frame++
  let moving = false
  if (!seeking) {
    for (let i = 0; i < mixer._drivers.length; i++)
      moving = mixer._drivers[i]._drive(seconds) || moving
    moving = stepFades(actions, seconds) || moving
  }
  let took = false
  const order = ordered(state.order, actions)
  for (let i = 0; i < order.length; i++) {
    const action = order[i]
    action.unbindStale()
    // A seek moves no clock: the move owed waits for the next update.
    if (!seeking) {
      moveAction(action, action.time + seconds * action.timeScale + action._owed)
      action._owed = 0
    }
    moving ||= action.playingNow && action.timeScale !== 0
    const take = sampleAction(state, action, blends)
    if (!take) continue
    if (!took) {
      state.position.clear()
      state.quaternion.clear()
    }
    took = true
    addRoot(state, action, take)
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
