// MIXER LOG: an action's fade and clock stepped as the mixers' update of layers, masks and root
// motion steps them (`mixerRich.ts`, not in the CDN core), the plain update's clock with them
// (`advance`), the listeners' calls that update holds until it ends (`told`), and what a mixer
// leaves that update while it is on its way (`Mixer._log`): each update's stretches, ends, weights
// and layers, each seek a layer or a mask waits on, in the order they were made, each with what the
// walk reads of its action as it stood then (`modeOf`). Once it arrived that update walks them in
// that order (`walkLog`), so its world lands where one that had it all along stands.
import type { Action, Mixer } from './mixer.ts'
import { rootTakeOf } from './rootTake.ts'

/** Whether `action` walks the stretches its clock passes (`actionTime.ts`): it listens to its
 *  events or laps, or takes root motion. */
export const walksClip = (action: Action) => action.onEvent || action.onLoop || action.rootMotion

/** What `action` counts in its mixer's blend: its weight by its fade's factor (`Action._fade`). */
export const fadedWeight = (action: Action) => action.weight * action._fade

/** Whether `action`'s clock moving from `from` to `to` takes it onto its end: a `'once'` action's
 *  move forward reaching its clip's end — one standing still there plays on. */
export const endsAt = (action: Action, from: number, to: number) =>
  action.loop === 'once' && to > from && to >= action.clip.duration

/** Ends `action`, a `'once'` action its clock took onto its end (`endsAt`): stopped there, its
 *  fade and blend out ended. */
export function finish(action: Action) {
  action.playingNow = false
  action._endFade()
}

/** Advances `action`'s clock by `seconds`; a `'once'` action it takes onto its end ends there
 *  (`finish`), sampled one last time — one standing still at its end keeps its pose and plays on.
 *  Whether it ended. */
export function advance(action: Action, seconds: number) {
  const from = action.time,
    to = (action.time = from + seconds * action.timeScale),
    ended = endsAt(action, from, to)
  if (ended) finish(action)
  return ended
}

/** The listeners' calls an update of the rich kind makes, held until it ends (`dispatch`,
 *  `actionTime.ts`) as Unreal queues its notifies and dispatches them once its update ended
 *  (`UAnimInstance::DispatchQueuedAnimEvents`): pairs of an action and what it tells — an event's
 *  name, a lap (`LAP`), its end (`END`). */
export const told: (Action | string | number)[] = []
export const LAP = 0,
  END = 1

/** The smallest time left a blend out starts fading at: a montage of no blend out ends at its end. */
const LAST_MOMENT = 1e-6

/** Starts `action`'s blend out, a montage's (`Mixer.playMontage`), once the time left to its clock
 *  reaches it — Unreal's `FAnimMontageInstance::Advance` auto blend out, over the time left. */
function startBlendOut(action: Action) {
  if (!(action._blendOut >= 0) || action._fadeRate < 0 || action.loop !== 'once') return
  const left = (action.clip.duration - action.time) / action.timeScale
  if (action.timeScale > 0 && left <= Math.max(action._blendOut, LAST_MOMENT))
    action.fadeOut(Math.max(left, 0))
}

/** Moves `action`'s fade by `seconds`, up to 1 or down to 0 by the sign of its rate; once it is
 *  there — at once for a rate of no time, infinite, or `NaN`, which stays where it stands —, it
 *  ends: an action faded out stops. Whether it stopped, for its caller to tell (`stepFades`). */
function stepFade(action: Action, seconds: number) {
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

/**
 * Moves the fade of each playing action of `actions` by `seconds` (`stepFade`), a montage's blend
 * out started first (`startBlendOut`), and tells a fade out's end (`onFinished`): held until the
 * rich update ends (`told`), ahead of what its clocks tell, or, while that update is on its way,
 * logged into `log` at the head of the update's group, to tell once it arrived. A fade that still
 * runs or holds short of all of it keeps `mixer` on that update (`Mixer._pending`). Whether a fade
 * still runs.
 */
export function stepFades(
  mixer: Mixer,
  actions: ReadonlySet<Action>,
  seconds: number,
  log: Log | null,
) {
  let fading = false,
    held = false
  for (const action of actions) {
    if (!action.playingNow) continue
    startBlendOut(action)
    if (action._fadeRate !== 0 && stepFade(action, seconds) && action.onFinished)
      if (log) push(log, action, 0, 0, 0, action.layer, FADED)
      else told.push(action, END)
    fading ||= action._fadeRate !== 0
    held ||= action._fade !== 1
  }
  if (fading || held) mixer._pending = true
  return fading
}

/** The numbers of a record of the log (`Log`), at these offsets: where its action's clock stood
 *  and where the update took it — a seek's time, at `TO` —, the weight it counted (`fadedWeight`),
 *  the layer it stood in, and its kind with what the walk reads of its action (`modeOf`). A group's
 *  head holds its mixer's root bone, by its rank in `Log.bones`, at `FROM`, and 1 at `TO` when the
 *  mixer moved its root by its root motion (`Mixer.applyRootMotion`). */
const STRIDE = 5
export const FROM = 0,
  TO = 1,
  WEIGHT = 2,
  LAYER = 3,
  KIND = 4
/** A record's kind, the low bits of its `KIND` (`kindOf`): a group's head's, 0; an action a seek
 *  posed, at its time; a stretch a clock passed; one that took a `'once'` action listening to its
 *  end (`onFinished`) onto it; a fade out's end, its action listening to it. */
export const POSED = 1,
  PASSED = 2,
  ENDED = 3,
  FADED = 4
/** What the walk reads of a stretch's action, the high bits of its `KIND` (`modeOf`): its loop — a
 *  `'once'` action's none —, whether it listened to its events and its laps, and whether it took
 *  root motion of its mixer's root bone; whether it listened to its end is its kind (`ENDED`). */
export const REPEAT = 8,
  PINGPONG = 16,
  EVENTS = 32,
  LAPS = 64,
  ROOT = 128
const LOOPS = ['once', 'repeat', 'pingpong']

/** What the walk of a stretch of `action` reads of it as it stands now: logged with the stretch, a
 *  loop, a listener or root motion changed before the walk walks it as it was. */
export const modeOf = (action: Action) =>
  (LOOPS.indexOf(action.loop) * REPEAT) |
  (action.onEvent ? EVENTS : 0) |
  (action.onLoop ? LAPS : 0) |
  (rootTakeOf(action) ? ROOT : 0)

/** The groups a log keeps, at most: about four seconds of updates at 60 a second, past any wait
 *  for the rich update in a page, whose frames wait for its family. Past it each new group folds
 *  into the last (`fold`): a host's own updates, a family that never arrives. */
const MAX_GROUPS = 256

/** The records past which a stretch folded joins any stretch of its action before it, not only the
 *  one it goes on from (`joins`): the bound of a log whose clocks are written between updates. */
const MAX_RECORDS = 4096

/** Records: each one's action, none for a group's head, and its numbers (`STRIDE`) apart from
 *  them, so that no number is boxed. */
type Records = { actions: (Action | null)[]; numbers: number[] }

/** What a mixer leaves the rich update while it is on its way (`Mixer._log`), record by record. */
export type Log = Records & {
  /** How many groups it keeps (`MAX_GROUPS`). */ groups: number
  /** Whether one of them poses a seek's actions: a seek posed now is kept too while one waits. */
  seeks: boolean
  /** The root bones its groups were logged with, each once (`Mixer.rootBone`). */
  bones: (string | null)[]
}

/** `mixer`'s log (`Mixer._log`); `undefined` while nothing was logged since the last walk. */
export const logOf = (mixer: Mixer) => mixer._log as Log | undefined

/** `mixer`'s log, made empty when it has none. */
export const logFor = (mixer: Mixer): Log =>
  logOf(mixer) ?? (mixer._log = { actions: [], numbers: [], groups: 0, seeks: false, bones: [] })

/** Number `field` of record `r` of `records` (`STRIDE`). */
export const numberAt = ({ numbers }: Records, r: number, field: number) =>
  numbers[r * STRIDE + field]

/** The kind of record `r` of `records` (`POSED`, `PASSED`, `ENDED`, `FADED`). */
export const kindOf = (records: Records, r: number) => numberAt(records, r, KIND) & 7

function push(
  log: Records,
  action: Action | null,
  from: number,
  to: number,
  weight: number,
  layer: number,
  kind: number,
) {
  log.actions.push(action)
  log.numbers.push(from, to, weight, layer, kind)
}

/** Opens a group at the end of `log` for an update or a seek of `mixer`: the record that heads it,
 *  with the root bone and whether the root moves by its root motion. */
export function openGroup(log: Log, { rootBone, applyRootMotion }: Mixer) {
  const head = log.actions.length
  let bone = log.bones.indexOf(rootBone)
  if (bone < 0) bone = log.bones.push(rootBone) - 1
  push(log, null, bone, applyRootMotion ? 1 : 0, 0, 0, 0)
  return head
}

/** The record after the group `head` heads: the next group's head, or the end of `records`. */
export function groupEnd({ actions }: Records, head: number) {
  let end = head + 1
  while (end < actions.length && actions[end] !== null) end++
  return end
}

/** The record after the run of records of one action that `r` starts, up to `end`: a group holds
 *  each action's records together. */
export function runEnd({ actions }: Records, r: number, end: number) {
  let next = r + 1
  while (next < end && actions[next] === actions[r]) next++
  return next
}

/** Moves `action`'s clock by `seconds` while the rich update is on its way, as that update moves it
 *  (`moveAction`): ended on its end (`advance`), and what that update would walk logged into `log`
 *  — the stretch it passed, for its events and root motion, with the weight it counts, the layer it
 *  stands in and what the walk reads of it (`modeOf`), and its end, to tell after them. */
export function moveHeld(log: Log, action: Action, seconds: number) {
  const from = action.time,
    ended = advance(action, seconds)
  if (walksClip(action) || (ended && action.onFinished))
    push(
      log,
      action,
      from,
      action.time,
      fadedWeight(action),
      action.layer,
      (ended && action.onFinished ? ENDED : PASSED) | modeOf(action),
    )
}

/** Logs `action`, posed by a seek, at the time it stands at, into the seek's group of `log`. */
export const logPosed = (log: Log, action: Action) =>
  push(log, action, 0, action.time, 0, action.layer, POSED)

/** Closes the group `head` heads, the last of `log`, a seek's (`seek`) or an update's: one that
 *  tells and poses nothing is dropped — clocks that stood still pass nothing, their weights blend no
 *  move —, a seek that poses the actions the seek before posed replaces it (`replaces`), any other
 *  is kept, every update its own group, so the walk tells and moves as update by update; past
 *  `MAX_GROUPS` it folds into the group before it (`fold`). */
export function closeGroup(log: Log, head: number, seek: boolean) {
  if (log.actions.length > head + 1 && (seek ? !replaces(log, head) : tells(log, head))) {
    log.seeks ||= seek
    if (log.groups < MAX_GROUPS) log.groups++
    else fold(log, head)
    return
  }
  log.actions.length = head
  log.numbers.length = head * STRIDE
}

/** Whether the update whose group `head` heads, the last of `log`, tells anything: a clock that
 *  moved, an end. */
function tells(log: Log, head: number) {
  for (let r = head + 1; r < log.actions.length; r++)
    if (numberAt(log, r, FROM) !== numberAt(log, r, TO) || kindOf(log, r) !== PASSED) return true
  return false
}

/** Whether the seek whose group `head` heads, the last of `log`, poses the actions the group before
 *  it, a seek's, posed, in the same order: posed again over that pose, each at its own time, it
 *  leaves the pose it alone leaves, so its times are written into that group in its place — a bake
 *  of seeks keeps one. */
function replaces(log: Log, head: number) {
  const { actions, numbers } = log,
    size = actions.length - head,
    last = head - size
  if (last < 0 || actions[last] !== null) return false
  for (let k = 1; k < size; k++)
    if (actions[last + k] !== actions[head + k] || kindOf(log, last + k) !== POSED) return false
  for (let k = 1; k < size; k++)
    numbers[(last + k) * STRIDE + TO] = numbers[(head + k) * STRIDE + TO]
  return true
}

/** A record's numbers set aside while it moves (`fold`): made once. */
const moving = [0, 0, 0, 0, 0]

/**
 * Folds the group `head` heads, the last of `log`, into the group before it, past `MAX_GROUPS`: its
 * head's bone and root move taken, each of its records joined to a record of its action there or
 * moved after them (`placeOf`), its head and what it held then dropped. The walk of that group
 * tells each event and end it holds once, an update's and a seek's in one group. Makes nothing.
 */
function fold(log: Log, head: number) {
  const { actions, numbers } = log
  let into = head - 1
  while (actions[into] !== null) into--
  numbers[into * STRIDE + FROM] = numbers[head * STRIDE + FROM]
  numbers[into * STRIDE + TO] = numbers[head * STRIDE + TO]
  for (let r = head + 1; r < actions.length; r++) {
    const at = placeOf(log, into, head, r),
      action = actions[r]
    if (at < 0) continue
    for (let k = 0; k < STRIDE; k++) moving[k] = numbers[r * STRIDE + k]
    actions.copyWithin(at + 1, at, r)
    numbers.copyWithin((at + 1) * STRIDE, at * STRIDE, r * STRIDE)
    actions[at] = action
    for (let k = 0; k < STRIDE; k++) numbers[at * STRIDE + k] = moving[k]
    head++
  }
  actions.length = head
  numbers.length = head * STRIDE
}

/** Where record `r` of `log` goes in the group `into` heads, whose records end at `head`: -1 once
 *  it joined a record of its action there (`joins`), else after them, so that a group still holds
 *  each action's records together — at its end for an action that has none. */
function placeOf(log: Log, into: number, head: number, r: number) {
  const actions = log.actions
  let after = -1
  for (let at = head - 1; at > into; at--) {
    if (actions[at] !== actions[r]) {
      if (after >= 0) break
      continue
    }
    if (joins(log, at, r)) return -1
    if (after < 0) after = at + 1
  }
  return after < 0 ? head : after
}

/**
 * Joins record `r` of `log`, of the group being folded (`fold`), into record `at`, of the same
 * action, and whether it did: a seek's pose takes the later time; a stretch at the same layer, its
 * action walked the same (`modeOf`) and its clock the same way, joins the stretch it goes on from,
 * or past `MAX_RECORDS` any stretch — one stretch from the first's start to the later's end, its
 * events, laps and end told once —, counting their weights by their lengths; past it too a fade
 * out's end joins one, told once.
 */
function joins(log: Log, at: number, r: number) {
  const n = log.numbers,
    o = at * STRIDE,
    i = r * STRIDE,
    was = n[o + KIND] & 7,
    kind = n[i + KIND] & 7
  if (was === POSED || kind === POSED) {
    if (was === kind) n[o + TO] = n[i + TO]
    return was === kind
  }
  const a = n[o + TO] - n[o + FROM],
    b = n[i + TO] - n[i + FROM],
    late = log.actions.length >= MAX_RECORDS
  if (n[o + KIND] - was !== n[i + KIND] - kind || n[o + LAYER] !== n[i + LAYER] || a * b < 0)
    return false
  if (was === FADED || kind === FADED) return late && was === kind
  if (!late && (was !== PASSED || n[o + TO] !== n[i + FROM])) return false
  const la = Math.abs(a),
    lb = Math.abs(b)
  n[o + WEIGHT] = la === 0 ? n[i + WEIGHT] : (n[o + WEIGHT] * la + n[i + WEIGHT] * lb) / (la + lb)
  n[o + TO] = n[i + TO]
  n[o + KIND] = Math.max(n[o + KIND], n[i + KIND])
  return true
}
