// MIXER LOG: an action's fade and clock stepped as the mixers' update of layers, masks and root
// motion steps them (`mixerRich.ts`, not in the CDN core), the plain update's clock with them
// (`advance`), the listeners' calls that update holds until it ends (`told`), and what a mixer
// leaves that update while it is on its way (`Mixer._log`): each update's stretches, ends, weights
// and layers, each seek a layer or a mask waits on, in the order they were made, each with what the
// walk reads of its action as it stood then (`modeOf`). Once it arrived that update walks them in
// that order (`walkLog`), so its world lands where one that had it all along stands.
import type { Action, Mixer } from './mixer.ts'
import type { ClipEvent } from './clip.ts'
import { rootTakeOf } from './rootTake.ts'
import { FADE, GOAL, SINCE, UNTIL, handed } from './handOver.ts'

/** Whether `action` walks the stretches its clock passes (`actionTime.ts`): it listens to its
 *  events, their ends or its laps, takes root motion, or holds a window of its clip open, which its
 *  next move closes. */
export const walksClip = (action: Action) =>
  action.onEvent || action.onEventEnd || action.onLoop || action.rootMotion || action._opened

/** Writes what `action` counts in its mixer's blend — its weight by its fade's factor
 *  (`Action._fade`) — into `handed[slot]` (`handOver.ts`). */
export function weighFaded(action: Action, slot: number) {
  handed[slot] = action._weight * action._fade
}

/** Whether `action`'s clock moving from `handed[SINCE]` to `handed[UNTIL]` (`handOver.ts`) takes it
 *  onto its end: a `'once'` action's move forward reaching its clip's end — one standing still there
 *  plays on. */
export function endsAt(action: Action) {
  const from = handed[SINCE],
    to = handed[UNTIL]
  return action.loop === 'once' && to > from && to >= action.clip.duration
}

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
  const from = action._time,
    to = from + seconds * action._timeScale
  // Its time set in place, as `moveAction` sets it (`Action._timeTo`).
  handed[GOAL] = to
  action._timeTo()
  handed[SINCE] = from
  handed[UNTIL] = to
  const ended = endsAt(action)
  if (ended) finish(action)
  return ended
}

/** What holds the states a graph entered for its listener (`Graph.onEnter`): told each, as one
 *  number naming the state entered and the one left (`tellEntered`), once the update that entered
 *  them ended. */
export type Entering = { _entered(pair: number): void }

/** What a listener's call held in `told` names: its action, what it tells and, for a close, the
 *  listener it had (`tell`); or a graph, `ENTER` and the states (`tellEntered`). */
type Told = Action | Entering | ClipEvent | Action['onEventEnd'] | string | number

/** The listeners' calls an update of the rich kind makes, held until it ends (`dispatch`,
 *  `actionTell.ts`) as Unreal queues its notifies and dispatches them once its update ended
 *  (`UAnimInstance::DispatchQueuedAnimEvents`): the first `count` of `calls`, three a call
 *  (`tell`, `tellEntered`). The slots past `count` are kept, emptied, so that an update that tells
 *  makes nothing once `calls` has room for the most one held — a list's length set back to 0 would
 *  give its room up —; only the room a burst took past what the frames hold lately is given back,
 *  once nothing is held (`easeTold`, `actionTell.ts`). `held`, in slots: the most this frame held,
 *  the frames' before it counted a thousandth less a frame — a world's walk of its mixers is one
 *  frame however many mixers it updates, a page's own update outside one is one. */
export const told = { calls: [] as Told[], count: 0, held: 0 }
export const LAP = 0,
  END = 1,
  ENTER = 2

/** Holds until the update under way ends (`told`) what `action` tells — an event's name, a lap
 *  (`LAP`), its end (`END`), a window of its clip closed (the `ClipEvent`) —, a close told to
 *  `heard`, the listener it had where that changed since (a graph's leader let go), else to its
 *  own `onEventEnd` as it stands when told. */
export function tell(
  action: Action,
  what: ClipEvent | string | number,
  heard: Action['onEventEnd'] = null,
) {
  const { calls } = told
  calls[told.count++] = action
  calls[told.count++] = what
  calls[told.count++] = heard
}

/** Holds until the update under way ends (`told`) that `entering`, a graph, entered a state: `pair`
 *  names it and the state it left, for its listener to read back (`Entering._entered`). */
export function tellEntered(entering: Entering, pair: number) {
  const { calls } = told
  calls[told.count++] = entering
  calls[told.count++] = ENTER
  calls[told.count++] = pair
}

/** The smallest time left a blend out starts fading at: a montage of no blend out ends at its end. */
const LAST_MOMENT = 1e-6

/** Starts `action`'s blend out, a montage's (`Mixer.playMontage`), once the time left to its clock
 *  reaches it — Unreal's `FAnimMontageInstance::Advance` auto blend out, over the time left. */
function startBlendOut(action: Action) {
  if (!(action._blendOut >= 0) || action._fadeRate < 0 || action.loop !== 'once') return
  const left = (action.clip.duration - action._time) / action._timeScale
  if (!(action._timeScale > 0 && left <= Math.max(action._blendOut, LAST_MOMENT))) return
  // Its fade's seconds handed in place (`Action._fadeOut`), as `fadeOut` would take them.
  handed[FADE] = Math.max(left, 0)
  action._fadeOut()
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
 * rich update ends (`told`), told with its other ends after the events and laps its clocks passed
 * (`dispatch`), or, while that update is on its way, logged into `log`, to tell once it arrived.
 * A fade that still runs or holds short of all of it keeps `mixer` on that update
 * (`Mixer._pending`). Whether a fade still runs.
 */
export function stepFades(
  mixer: Mixer,
  actions: readonly Action[],
  seconds: number,
  log: Log | null,
) {
  let fading = false,
    held = false
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i]
    if (!action.playingNow) continue
    startBlendOut(action)
    if (action._fadeRate !== 0 && stepFade(action, seconds) && action.onFinished)
      if (log) push(log, action, 0, 0, 0, action._layer, FADED, 0)
      else tell(action, END)
    fading ||= action._fadeRate !== 0
    held ||= action._fade !== 1
  }
  if (fading || held) mixer._pending = true
  return fading
}

/** The numbers of a record of the log (`Log`), at these offsets: where its action's clock stood
 *  and where the update took it — a seek's time, at `TO` —, the weight it counted (`weighFaded`),
 *  the layer it stood in, its kind, what the walk reads of its action (`modeOf`), and how many
 *  updates it holds — one, more once stretches joined (`joins`): what bounds the laps its walk
 *  tells (`walkStretch`). A group's head holds its mixer's root bone, by its rank in `Log.bones`,
 *  at `FROM`, 1 at `TO` when the mixer moved its root by its root motion
 *  (`Mixer.applyRootMotion`), and `POSED` at `KIND` when the group poses a seek's actions. */
const STRIDE = 7
export const FROM = 0,
  TO = 1,
  WEIGHT = 2,
  LAYER = 3,
  KIND = 4,
  MODE = 5,
  UPDATES = 6
/** A record's kind (`KIND`): an action a seek posed, at its time; a stretch a clock passed; one
 *  that took a `'once'` action listening to its end (`onFinished`) onto it; a fade out's end, its
 *  action listening to it. */
export const POSED = 1,
  PASSED = 2,
  ENDED = 3,
  FADED = 4
/** What the walk reads of a stretch's action (`MODE`, `modeOf`): its loop — a `'once'` action's
 *  none —, whether it listened to its events, to its laps and to its windows' closes, and whether
 *  it took root motion of its mixer's root bone; whether it listened to its end is its kind
 *  (`ENDED`). */
export const REPEAT = 1,
  PINGPONG = 2,
  EVENTS = 4,
  LAPS = 8,
  ROOT = 16,
  ENDS = 32
const LOOPS = ['once', 'repeat', 'pingpong']

/** What the walk of a stretch of `action` reads of its loop and listeners as they stand now:
 *  logged with the stretch (`moveHeld`, with its root motion), a loop or a listener changed before
 *  the walk walks it as it was. */
export const modeOf = (action: Action) =>
  LOOPS.indexOf(action.loop) |
  (action.onEvent ? EVENTS : 0) |
  (action.onLoop ? LAPS : 0) |
  (action.onEventEnd ? ENDS : 0)

/** `weight` counted over `length` and `more` over `longer`, by their lengths: one stretch's weight
 *  of two joined, `more` alone when neither is long. */
export const byLength = (weight: number, length: number, more: number, longer: number) =>
  length + longer === 0 ? more : (weight * length + more * longer) / (length + longer)

/** The groups a log keeps, at most — one more each time its root bone or root move changed
 *  past them (`closeGroup`): about four seconds of updates at 60 a second, past any wait for the
 *  rich update in a page, whose frames wait for its family. Past it each new group folds into the
 *  last (`fold`): a host's own updates, a family that never arrives. */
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
  /** The root bones its groups were logged with, a new one each time it changed (`Mixer.rootBone`). */
  bones: (string | null)[]
  /** The head of the last group it keeps, -1 while none. */ last: number
  /** Whether the group open tells anything: a clock that moved, an end (`closeGroup`). */
  tells: boolean
}

/** `mixer`'s log (`Mixer._log`); `undefined` while nothing was logged since the last walk. */
export const logOf = (mixer: Mixer) => mixer._log as Log | undefined

/** `mixer`'s log, made empty when it has none. */
export const logFor = (mixer: Mixer): Log =>
  logOf(mixer) ??
  (mixer._log = {
    actions: [],
    numbers: [],
    groups: 0,
    seeks: false,
    bones: [],
    last: -1,
    tells: false,
  })

/** Number `field` of record `r` of `records` (`STRIDE`). */
export const numberAt = ({ numbers }: Records, r: number, field: number) =>
  numbers[r * STRIDE + field]

function push(
  log: Log,
  action: Action | null,
  from: number,
  to: number,
  weight: number,
  layer: number,
  kind: number,
  mode: number,
) {
  log.actions.push(action)
  log.numbers.push(from, to, weight, layer, kind, mode, 1)
  log.tells ||= from !== to || kind !== PASSED
}

/** Opens a group at the end of `log` for an update or a seek of `mixer`: the record that heads it,
 *  with the root bone and whether the root moves by its root motion. */
export function openGroup(log: Log, { rootBone, applyRootMotion }: Mixer) {
  const head = log.actions.length,
    bones = log.bones
  if (bones.at(-1) !== rootBone) bones.push(rootBone)
  push(log, null, bones.length - 1, +applyRootMotion, 0, 0, 0, 0)
  log.tells = false
  return head
}

/** Moves `action`'s clock by `seconds` while the rich update is on its way, as that update moves it
 *  (`moveAction`): ended on its end (`advance`), and what that update would walk logged into `log`
 *  — the stretch it passed, for its events and root motion, with the weight it counts, the layer it
 *  stands in and what the walk reads of it (`modeOf`, `ROOT`), and its end, to tell after them. */
export function moveHeld(log: Log, action: Action, seconds: number) {
  const from = action._time,
    ended = advance(action, seconds) && action.onFinished
  if (walksClip(action) || ended)
    push(
      log,
      action,
      from,
      action._time,
      action._weight * action._fade,
      action._layer,
      ended ? ENDED : PASSED,
      modeOf(action) | (rootTakeOf(action) ? ROOT : 0),
    )
}

/** Logs `action`, posed by a seek, at the time it stands at, into the seek's group of `log`. */
export const logPosed = (log: Log, action: Action) =>
  push(log, action, 0, action._time, 0, action._layer, POSED, 0)

/**
 * Closes the group `head` heads, the last of `log`, a seek's (`seek`) or an update's: one that
 * tells and poses nothing is dropped — clocks that stood still pass nothing, their weights blend no
 * move —, a seek that poses the actions the seek before posed replaces it (`replaces`), any other
 * is kept, every update its own group, so the walk tells and moves as update by update; past
 * `MAX_GROUPS` it folds into the group before it (`fold`) when both moved the root alike — the same
 * root bone, the same `applyRootMotion` —, and keeps a group of its own when not.
 */
export function closeGroup(log: Log, head: number, seek: boolean) {
  const n = log.numbers,
    at = head * STRIDE,
    last = log.last * STRIDE
  if (log.actions.length > head + 1 && (seek ? !replaces(log, head) : log.tells)) {
    log.seeks ||= seek
    if (seek) n[at + KIND] = POSED
    if (log.groups < MAX_GROUPS || n[last + FROM] !== n[at + FROM] || n[last + TO] !== n[at + TO]) {
      log.groups++
      log.last = head
    } else fold(log, head)
    return
  }
  log.actions.length = head
  n.length = at
}

/** Whether the seek whose group `head` heads, the last of `log`, poses the actions the group before
 *  it, a seek's, posed, in the same order: posed again over that pose, each at its own time, it
 *  leaves the pose it alone leaves, so its times are written into that group in its place — a bake
 *  of seeks keeps one. */
function replaces(log: Log, head: number) {
  const { actions, numbers } = log,
    last = log.last,
    size = actions.length - head
  if (head - last !== size) return false
  for (let k = 1; k < size; k++)
    if (actions[last + k] !== actions[head + k] || numberAt(log, last + k, KIND) !== POSED)
      return false
  for (let k = 1; k < size; k++)
    numbers[(last + k) * STRIDE + TO] = numbers[(head + k) * STRIDE + TO]
  return true
}

/** A record's numbers set aside while it moves (`fold`): made once. */
const moving = new Float64Array(STRIDE)

/**
 * Folds the group `head` heads, the last of `log`, into the last group it keeps, past
 * `MAX_GROUPS`: whether it poses a seek's actions taken, each of its records joined to a record of
 * its action there or moved after them (`placeOf`), its head and what it held then dropped. The
 * walk of that group tells each event and end it holds once, an update's and a seek's in one
 * group. Makes nothing.
 */
function fold(log: Log, head: number) {
  const { actions, numbers } = log,
    into = log.last
  numbers[into * STRIDE + KIND] ||= numbers[head * STRIDE + KIND]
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
 * action walked the same (`MODE`) and its clock the same way, joins the stretch it goes on from,
 * or past `MAX_RECORDS` any stretch, counting their weights by their lengths (`byLength`) and
 * their updates (`UPDATES`): one stretch that spans both the way they went — forward from the
 * earlier start to the later end, backward the other way round, so a stretch never turns —, each
 * event and lap of it and its end told once. Past it too a fade out's end joins one, told once.
 */
function joins(log: Log, at: number, r: number) {
  const n = log.numbers,
    o = at * STRIDE,
    i = r * STRIDE,
    was = n[o + KIND],
    kind = n[i + KIND]
  if (was === POSED || kind === POSED) {
    if (was === kind) n[o + TO] = n[i + TO]
    return was === kind
  }
  const a = n[o + TO] - n[o + FROM],
    b = n[i + TO] - n[i + FROM],
    late = log.actions.length >= MAX_RECORDS
  if (n[o + MODE] !== n[i + MODE] || n[o + LAYER] !== n[i + LAYER] || a * b < 0) return false
  if (was === FADED || kind === FADED) return late && was === kind
  if (!late && (was !== PASSED || n[o + TO] !== n[i + FROM])) return false
  const forward = a + b >= 0
  n[o + WEIGHT] = byLength(n[o + WEIGHT], Math.abs(a), n[i + WEIGHT], Math.abs(b))
  n[o + FROM] = (forward ? Math.min : Math.max)(n[o + FROM], n[i + FROM])
  n[o + TO] = (forward ? Math.max : Math.min)(n[o + TO], n[i + TO])
  n[o + KIND] = Math.max(was, kind)
  n[o + UPDATES] += n[i + UPDATES]
  return true
}
