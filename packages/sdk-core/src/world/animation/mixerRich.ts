// The mixer's update once one of its playing actions asks more than a weighted blend: a layer
// over the base pose (`Action.layer`, a montage's slot), a mask (`Action.bones`,
// `Action.trackWeights`), root motion (`Action.rootMotion`), a listener (`onEvent`, `onEventEnd`,
// `onLoop`, `onFinished`), a fade (`fadeIn`, `fadeOut`, a montage's blend out), or a driver ticked
// ahead of it (`animation.graph`) — or one of its actions holds a window of its clip open, which
// it closes once its clock leaves it or it stops playing (`actionEvents.ts`). A mixer that asks
// none of them never comes here (`Mixer.update`): its update is the plain one. Nothing
// here is made per frame: the order, the layers' sums, the root's blends and its move are kept.
// The CDN core holds none of it: the animation graph's family carries it, and installs it
// (`installRich`) once it arrived — before it, a mixer that asks it logs what its clocks pass and
// its seeks (`mixerLog.ts`) and its world's frame waits for it (`mixer.ts`); the ragdoll's family
// too, whose get-up plays a montage (`ragdollGetUp.ts`).
import {
  dotQuaternion,
  multiplyQuaternion,
  normalizeQuaternion,
  rotateByQuaternion,
} from '../../../../math/src/quaternion/quaternion.ts'
import { Blend, type Blends } from './blend.ts'
import { difference } from './sample.ts'
import { laysOver, richUpdate, type Action, type Mixer } from './mixer.ts'
import { boundFor, clockOf, sampleTracks, slotOf, trackValue } from './actionSlots.ts'
import { CLIP_AT, COUNTED, GOAL, SINCE, UNTIL, WEIGHED, handed } from './handOver.ts'
import { maskOf } from './actionMask.ts'
import { moveAction, walkStretch } from './actionTime.ts'
import { endWindows, leaveWindows } from './actionEvents.ts'
import { dispatch, drop, hold } from './actionTell.ts'
import {
  END,
  ENDED,
  FADED,
  FROM,
  KIND,
  LAYER,
  MODE,
  PASSED,
  POSED,
  ROOT,
  TO,
  UPDATES,
  WEIGHT,
  byLength,
  weighFaded,
  logOf,
  numberAt,
  stepFades,
  tell,
  told,
  type Log,
} from './mixerLog.ts'
import { composeMove, moveIntoRoot, moveOf, richClock, stillMove, type Move } from './rootMotion.ts'
import { rootTakeOf, type RootTake } from './rootTake.ts'
import type { Object3D } from '../object/object3d.ts'

/** What ticks ahead of a mixer's update and sets its actions' weights and times (`animation.graph`). */
export type MixerDriver = {
  /** @internal One tick of `seconds`, before the mixer samples: whether a clock or a fade of it
   *  moved, so that its world draws the next frame. */
  _drive(seconds: number): boolean
  /** @internal The update it was last driven in (`richClock.frame`): each driven once an update,
   *  whatever its walk lets go of. */
  _drove: number
}

/** What a mixer keeps for this update, made once (`Mixer._rich`): its playing actions by layer,
 *  the runs of an update logged in the order it walks them (`walkUpdate`), the layers either is
 *  sorted by (`insertBy`), the actions, states and times a seek logged sets aside (`poseSeek`), the
 *  blends a layer over the base touched this update, the blends of its root motion and the move
 *  they give, the root bone found by name. */
type RichState = {
  order: Action[]
  records: number[]
  keys: number[]
  kept: Action[]
  playing: boolean[]
  times: number[]
  overs: Blend[]
  /** How many of `overs` this update touched. */ overCount: number
  held: { position: number[]; quaternion: number[] }
  position: Blend
  quaternion: Blend
  move: Move
  /** The root motion of the updates logged while this one was on its way, summed (`walkLog`), and
   *  whether it is owed: what the first update after them publishes ahead of its own — a seek
   *  publishes no root motion, as Unreal's `SetPosition` consumes none. */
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
    records: [],
    keys: [],
    kept: [],
    playing: [],
    times: [],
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

/** Inserts `item` into the first `count` of `order` by its key, which its caller wrote at
 *  `keys[count]` (`handOver.ts`), the key into `keys` alongside: after the items of a key not
 *  above it, so that each key keeps the order its items came in. How many both hold then. */
function insertBy<T>(order: T[], keys: number[], count: number, item: T) {
  const key = keys[count]
  let at = count
  for (; at > 0 && keys[at - 1] > key; at--) {
    order[at] = order[at - 1]
    keys[at] = keys[at - 1]
  }
  order[at] = item
  keys[at] = key
  return count + 1
}

/** `order` and `keys` cut to their first `count`, written over from the start the next time: a
 *  list's length set back to 0 gives its room up and the next one written makes it again, where one
 *  written over keeps it, so an update that sorts as many as the last makes nothing. */
function cut<T>(order: T[], keys: number[], count: number) {
  order.length = count
  keys.length = count
  return order
}

/** The playing actions, the lowest layer first, in their order within a layer (`insertBy`). One
 *  not playing that holds windows of its clip open — a pause between two updates — closes them
 *  (`endWindows`), as Unreal ends the notify states of a montage paused, whose frame gathers none:
 *  by an update, never by a seek's pose (`seeking`), which moves no clock — so a seek or a scrub
 *  tells no other action's close while the action it poses stands playing for its pose, and the
 *  seek of a log, which sets every action aside but those it poses (`poseSeek`), closes nothing. */
function ordered({ order, keys }: RichState, actions: readonly Action[], seeking: boolean) {
  let count = 0
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i]
    if (action.playingNow) {
      keys[count] = action._layer
      count = insertBy(order, keys, count, action)
    } else if (action._opened && !seeking) endWindows(action)
  }
  return cut(order, keys, count)
}

/** The sums of the layer above the base a blend gathers this update: that layer's weighted
 *  samples and their weight, as Unreal's slot gathers its montages' poses before laying them over
 *  its source pose (`FAnimInstanceProxy::SlotEvaluatePose`). */
type Over = { layer: number; sum: Float64Array; weight: number; filled: boolean; frame: number }

/** Adds one sample of an action of `layer`, above the base, counted `handed[WEIGHED]`
 *  (`handOver.ts`; below 0, none), to `blend`: the layers under it summed so far are folded first
 *  (`foldOver`), then the samples of `layer`, summed, replace them by their weight. The actions
 *  come layer by layer, the lowest first (`ordered`). */
function addOver(state: RichState, blend: Blend, value: ArrayLike<number>, layer: number) {
  const weight = Math.max(0, handed[WEIGHED]),
    over = (blend._over ??= {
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
  if (blend.weight < 1) {
    handed[WEIGHED] = 1 - blend.weight
    blend.add(blend.rest)
  }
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
 * core's write while this update is on its way shares. Its clip time and weights are handed in
 * place (`handOver.ts`).
 */
function sampleAction(state: RichState, action: Action, blends: Blends, take: RootTake | null) {
  weighFaded(action, WEIGHED)
  if (!laysOver(action)) return sampleTracks(action, blends, take)
  const weight = handed[WEIGHED]
  clockOf(action)
  const time = handed[CLIP_AT],
    layer = action._layer,
    additive = action.blendMode === 'additive',
    tracks = action.clip.tracks,
    bound = boundFor(action)
  let mask = maskOf(action)
  for (let t = 0; t < tracks.length; t++) {
    // Every track bound, masked or not: a node bound late reads the mask again (`slotOf`).
    const slot = slotOf(action, bound, t, blends)
    if (action._mask === undefined) mask = maskOf(action)
    if (!slot || (mask && mask[t] === 0)) continue
    const binding = slot.binding
    // Written each track: a slot made samples its reference (`Action.bindingOf`) through `handed`.
    handed[CLIP_AT] = time
    const value = trackValue(take, t, tracks[t], binding)
    // Each adder counts a weight below 0 as none (`Blends.add`, `addOver`).
    handed[WEIGHED] = mask ? weight * mask[t] : weight
    if (additive) blends.addDifference(slot.blend, difference(tracks[t], value, binding.reference!))
    else if (layer === 0) blends.add(slot.blend, value)
    else addOver(state, blends.touch(slot.blend), value, layer)
  }
}

/** The move of a take whose clock stood still this frame. */
const STILL = stillMove()

/** Adds the move of root take `take` to the root's blends, counted `handed[WEIGHED]` (below 0,
 *  none), in `layer`; the first of an update (`first`) clears them first. */
function addRoot(state: RichState, take: RootTake, layer: number, first: boolean) {
  const weight = Math.max(0, handed[WEIGHED]),
    move = moveOf(take) ?? STILL
  if (first) {
    state.position.clear()
    state.quaternion.clear()
  }
  // Written before each add: a layer's fold tops a blend up by its rest (`foldOver`).
  handed[WEIGHED] = weight
  if (layer === 0) state.position.add(move.all)
  else addOver(state, state.position, move.all, layer)
  handed[WEIGHED] = weight
  if (layer === 0) state.quaternion.add(move.turn)
  else addOver(state, state.quaternion, move.turn, layer)
}

/** Writes the root motion the root's blends hold into `state.move`, seen from the root, its bone
 *  named `bone`, and moves the root by it when `apply` (`applyRootMotion`): an update's, or one
 *  logged while this one was on its way with the bone and the flag it had then (`walkLog`). */
function blendRoot(mixer: Mixer, state: RichState, bone: string | null, apply: boolean) {
  const { move, held } = state
  state.position.write()
  state.quaternion.write()
  move.all.set(held.position)
  move.turn.set(held.quaternion)
  if (state.boneName !== bone || state.bone?._alive === false) {
    state.boneName = bone
    state.bone = bone === null ? null : (mixer.root.getObjectByName(bone) ?? null)
  }
  moveIntoRoot(move, state.bone, mixer.root)
  if (apply) applyRoot(mixer.root, move)
}

/** Publishes this update's root motion in `mixer.rootMotion` (`blendRoot`), after that of the
 *  updates logged while it was on its way when it owes it (`RichState.owes`), summed; with none
 *  `took` nor owed, a still one, once: a mixer stays on this update until it published it
 *  (`Mixer._rich`). */
function publishRoot(mixer: Mixer, state: RichState, took: boolean) {
  const { move, logged, owes } = state
  if (!took && !owes && !state.moved) return
  state.moved = took || owes
  if (took) blendRoot(mixer, state, mixer.rootBone, mixer.applyRootMotion)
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

/**
 * Walks what `mixer` made while this update was on its way (`Mixer._log`), in the order it made it,
 * group by group: each update walked (`walkUpdate`) and what it passed told at its end, from
 * `from` on in `told` (`dispatch`), each seek posed again (`poseSeek`) — both, a group folded past
 * the cap —; then the windows an action it walked holds open left where its clock stands now
 * (`leaveWhereNow`). Whether an update it walked moved the root: their moves summed in
 * `state.logged`, which the first update after them publishes ahead of its own (`publishRoot`), as
 * Unreal accumulates each tick's root motion (`FAnimMontageInstance::Advance`).
 */
function walkLog(
  mixer: Mixer,
  actions: readonly Action[],
  blends: Blends,
  state: RichState,
  from: number,
) {
  const log = logOf(mixer)
  if (!log) return false
  mixer._log = undefined
  let owes = false
  for (let head = 0; head < log.actions.length;) {
    const end = groupEnd(log, head)
    owes = walkUpdate(mixer, state, log, head, end) || owes
    dispatch(from)
    poseSeek(mixer, actions, blends, state, log, head, end)
    head = end
  }
  leaveWhereNow(log)
  dispatch(from)
  return owes
}

/** Leaves the windows each action `log` holds a record of keeps open where its clock stands now,
 *  once its logged stretches were walked (`walkLog`): those that do not hold its time closed — a
 *  seek's that posed now, logged for none (`Mixer._log`) —, and all of them where it plays no more —
 *  one stopped, faded out or let go meanwhile, whose stretches the walk opened them on —, as the
 *  seek and the stop closed them where that update was there all along. */
function leaveWhereNow({ actions }: Log) {
  for (let r = 0; r < actions.length; r++) {
    const action = actions[r]
    if (!action?._opened) continue
    if (!action.playingNow) {
      endWindows(action)
      continue
    }
    handed[UNTIL] = action._time
    leaveWindows(action, action._timeScale < 0)
  }
}

/** The record after the group `head` heads in `log`: the next group's head, or the end of `log`. */
export function groupEnd({ actions }: Log, head: number) {
  let end = head + 1
  while (end < actions.length && actions[end] !== null) end++
  return end
}

/** The record after the run of records of one action that `r` starts in `log`, up to `end`: a
 *  group holds each action's records together (`fold`). */
function runEnd({ actions }: Log, r: number, end: number) {
  let next = r + 1
  while (next < end && actions[next] === actions[r]) next++
  return next
}

/** Poses again the actions the seek of the group `head` heads in `log`, up to `end`, posed
 *  (`POSED`), alone at their times — what another action writes, the update after rewrites; one
 *  that left the mixer since (`Mixer._forget`) is the mixer's no more, posed and set by none —,
 *  each closing the windows it holds open that its time leaves, as the seek did (`Action.seek`);
 *  then gives each action back its state. A group whose head poses none (`closeGroup`) is left. */
function poseSeek(
  mixer: Mixer,
  actions: readonly Action[],
  blends: Blends,
  state: RichState,
  log: Log,
  head: number,
  end: number,
) {
  const { kept, playing, times } = state
  let count = 0
  if (numberAt(log, head, KIND) !== POSED) return
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i]
    kept[count] = action
    playing[count] = action.playingNow
    times[count++] = action._time
    action.playingNow = false
  }
  for (let r = head + 1; r < end; r++) {
    const action = log.actions[r]!
    if (numberAt(log, r, KIND) !== POSED || !actions.includes(action)) continue
    handed[UNTIL] = numberAt(log, r, TO)
    leaveWindows(action, action._timeScale < 0)
    action.playingNow = true
    handed[GOAL] = numberAt(log, r, TO)
    action._timeTo()
  }
  writeRich(mixer, actions, blends, 0, true)
  for (let i = 0; i < count; i++) {
    kept[i].playingNow = playing[i]
    handed[GOAL] = times[i]
    kept[i]._timeTo()
  }
  kept.length = 0
}

/**
 * Walks the update whose group `head` heads in `log`, up to `end`, as this update would have, with
 * the root bone and the flag of root motion it had (`openGroup`): its fade outs' ends held first
 * (`onFinished`), the windows their actions held open closed with them, as their stop closed them,
 * then each action's records the lowest layer first (`byLayer`) — the stretch its clock passed,
 * its events and root motion by the weight it counted, then its end, as its action stood then
 * (`MODE`, `WEIGHT`) —, to be told as the update told them (`dispatch`); its root motion blended
 * by the weights and layers it logged, an action's stretches counted by their lengths
 * (`byLength`), moves the root (`blendRoot`) and is summed into `state.logged`. Whether it moved
 * the root.
 */
function walkUpdate(mixer: Mixer, state: RichState, log: Log, head: number, end: number) {
  // An update of its own: each root take's move starts again (`takeStretch`).
  richClock.frame++
  const bone = log.bones[numberAt(log, head, FROM)]
  for (let r = head + 1; r < end; r++) {
    const action = log.actions[r]!
    if (numberAt(log, r, KIND) !== FADED) continue
    if (action._opened) endWindows(action)
    tell(action, END)
  }
  const runs = byLayer(state, log, head, end)
  let took = false
  for (let i = 0; i < runs.length; i++) {
    const action = log.actions[runs[i]]!,
      stop = runEnd(log, runs[i], end)
    let weight = 0,
      length = 0,
      layer = 0,
      take: RootTake | null = null
    for (let r = runs[i]; r < stop; r++) {
      const kind = numberAt(log, r, KIND),
        mode = numberAt(log, r, MODE)
      if (kind !== PASSED && kind !== ENDED) continue
      const from = numberAt(log, r, FROM),
        to = numberAt(log, r, TO),
        long = Math.abs(to - from)
      // The take found once a stretch, for its walk and the run's root motion.
      take = mode & ROOT ? rootTakeOf(action, bone, true) : null
      if (from !== to) {
        handed[SINCE] = from
        handed[UNTIL] = to
        handed[COUNTED] = numberAt(log, r, WEIGHT)
        walkStretch(action, mode, take, numberAt(log, r, UPDATES))
      }
      if (kind === ENDED) tell(action, END)
      weight = byLength(weight, length, numberAt(log, r, WEIGHT), long)
      length += long
      layer = numberAt(log, r, LAYER)
    }
    if (!take || !(weight > 0)) continue
    handed[WEIGHED] = weight
    addRoot(state, take, layer, !took)
    took = true
  }
  if (!took) return false
  foldOvers(state)
  blendRoot(mixer, state, bone, numberAt(log, head, TO) === 1)
  composeMove(state.logged, state.move.all, state.move.turn)
  return true
}

/** The runs of the update whose group `head` heads in `log`, up to `end` — each action's records
 *  (`runEnd`) —, into `state.records` in the order this update walks them: by the layer logged, in
 *  their order within a layer (`ordered`). */
function byLayer(state: RichState, log: Log, head: number, end: number) {
  const { records, keys } = state
  let count = 0
  for (let r = head + 1; r < end; r = runEnd(log, r, end)) {
    keys[count] = numberAt(log, r, LAYER)
    count = insertBy(records, keys, count, r)
  }
  return cut(records, keys, count)
}

/**
 * One update of `mixer`, `seconds` long: the seeks and updates it made while this update was on
 * its way walked first, in the order it made them (`walkLog`), then its drivers ticked, its fades
 * moved (neither in a seek or an `evaluate`), each playing action, the lowest layer first,
 * advanced and sampled, the layers folded and the blends written; the root motion it took
 * published, after that of the updates walked — by an update, never by a seek, which leaves
 * `mixer.rootMotion` as it stands —; what its clocks and fades passed, held meanwhile (`hold`),
 * told last (`dispatch`), its events, laps and closes, then its ends, so a listener that seeks or
 * updates finds this update whole, as Unreal dispatches its notifies, then its montages' ends.
 * Whether a clock, a fade or a driver still moves: an action held (`timeScale` 0), a graph on a
 * held pose, ask no frame.
 */
function writeRich(
  mixer: Mixer,
  actions: readonly Action[],
  blends: Blends,
  seconds: number,
  seeking: boolean,
) {
  const from = told.count,
    was = hold(true)
  let moving: boolean
  try {
    moving = updateRich(mixer, actions, blends, seconds, seeking, from)
  } catch (thrown) {
    drop(from)
    throw thrown
  } finally {
    hold(was)
  }
  dispatch(from)
  return moving
}

/** `writeRich`'s update, what it tells held from `from` on in `told`; whether a clock, a fade or a
 *  driver still moves. */
function updateRich(
  mixer: Mixer,
  actions: readonly Action[],
  blends: Blends,
  seconds: number,
  seeking: boolean,
  from: number,
) {
  const state = (mixer._rich ??= richState()) as RichState
  // Nothing logged nor fading, nothing read: an update's one read of what it is left (`_pending`).
  if (mixer._pending && walkLog(mixer, actions, blends, state, from)) state.owes = true
  richClock.frame++
  let moving = false
  if (!seeking) {
    // Left to this update from now on only by what its drivers and fades leave it (`stepFades`).
    mixer._pending = false
    // Each driver once (`_drove`), whichever a drive lets go of — itself, those before or after
    // it, a graph a parameter's function disposes —: a list changed under the walk is walked again
    // from its start, the drivers already driven passed.
    const drivers = mixer._drivers,
      frame = richClock.frame
    for (let i = 0; i < drivers.length; i++) {
      const driver = drivers[i]
      if (driver._drove === frame) continue
      driver._drove = frame
      moving = driver._drive(seconds) || moving
      if (drivers[i] !== driver) i = -1
    }
    moving = stepFades(mixer, actions, seconds, null) || moving
  }
  let took = false
  const order = ordered(state, actions, seeking)
  for (let i = 0; i < order.length; i++) {
    const action = order[i]
    action.unbindStale()
    const take = rootTakeOf(action)
    // A seek moves no clock. Where it takes the clock, handed in place (`handOver.ts`).
    if (!seeking) {
      handed[GOAL] = action._time + seconds * action._timeScale
      moveAction(action, true, take)
    }
    moving ||= action.playingNow && action._timeScale !== 0
    sampleAction(state, action, blends, take)
    if (!take) continue
    weighFaded(action, WEIGHED)
    addRoot(state, take, action._layer, !took)
    took = true
  }
  foldOvers(state)
  blends.write()
  if (!seeking) publishRoot(mixer, state, took)
  return moving
}

/** Installs this update in the mixers (`richUpdate`), and its close of the windows an action
 *  holds open: what the animation graph's family does once it arrived, and a graph made. */
export function installRich() {
  richUpdate.write = writeRich
  richUpdate.leave = leaveWindows
  richUpdate.asked = false
}
