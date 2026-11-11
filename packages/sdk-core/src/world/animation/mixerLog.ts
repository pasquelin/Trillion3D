// MIXER LOG: an action's fade and clock stepped as the mixers' update of layers, masks and root
// motion steps them (`mixerRich.ts`, not in the CDN core), the plain update's clock with them
// (`advance`), and what a mixer leaves that update while it is on its way (`Mixer._log`): each
// update's stretches, ends, weights and layers, each seek a layer or a mask waits on, in the order
// they were made. Once it arrived that update walks them in that order (`walkLog`), so its world
// lands where one that had it all along stands.
import type { Action, Mixer } from './mixer.ts'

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
 * out started first (`startBlendOut`), and tells a fade out's end (`onFinished`): at once — the
 * rich update's step, ahead of its clocks —, or, while that update is on its way, logged into
 * `log` at the head of the update's group, to tell once it arrived. A fade that still runs or holds
 * short of all of it keeps `mixer` on that update (`Mixer._pending`). Whether a fade still runs.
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
    if (action._fadeRate !== 0 && stepFade(action, seconds)) {
      if (!log) action.onFinished?.(action)
      // Below every layer: told ahead of the clocks, as at once.
      else if (action.onFinished) push(log, action, 0, 0, 0, -Infinity, FADED)
    }
    fading ||= action._fadeRate !== 0
    held ||= action._fade !== 1
  }
  if (fading || held) mixer._pending = true
  return fading
}

/** The numbers of a record of the log (`Log`), at these offsets: where its action's clock stood
 *  and where the update took it — a seek's time, at `TO` —, the weight it counted (`fadedWeight`),
 *  the layer it stood in — a fade out's end below all —, and the record's kind. */
const LOG_STRIDE = 5
export const FROM = 0,
  TO = 1,
  WEIGHT = 2,
  LAYER = 3,
  KIND = 4
/** A record's kind: the head of an update's group or of a seek's; a stretch a clock passed, one
 *  that took a `'once'` action onto its end, a fade out's end. An action a seek posed reads its
 *  time alone. */
export const UPDATE = 0,
  SEEK = 1,
  ENDED = 3,
  FADED = 4
const PASSED = 2

/** The groups a log keeps, at most: about four seconds of updates at 60 a second, past any wait
 *  for the rich update in a page, whose frames wait for its family. Past it they merge two by two
 *  (`halve`): a host's own updates, a family that never arrives. */
const MAX_GROUPS = 256

/** Records: each one's action, none for a group's head, and its numbers (`LOG_STRIDE`) apart from
 *  them, so that no number is boxed. */
type Records = { actions: (Action | null)[]; numbers: number[] }

/** What a mixer leaves the rich update while it is on its way (`Mixer._log`), record by record. */
export type Log = Records & {
  /** How many groups it keeps (`MAX_GROUPS`). */ groups: number
  /** Whether one of them is a seek's: a seek posed now is kept too while one waits. */
  seeks: boolean
}

/** `mixer`'s log (`Mixer._log`); `undefined` while nothing was logged since the last walk. */
export const logOf = (mixer: Mixer) => mixer._log as Log | undefined

/** `mixer`'s log, made empty when it has none. */
export const logFor = (mixer: Mixer): Log =>
  logOf(mixer) ?? (mixer._log = { actions: [], numbers: [], groups: 0, seeks: false })

/** Number `field` of record `r` of `records` (`LOG_STRIDE`). */
export const numberAt = ({ numbers }: Records, r: number, field: number) =>
  numbers[r * LOG_STRIDE + field]

/** Whether record `r` of `records` moved its action's clock. */
export const moved = (records: Records, r: number) =>
  numberAt(records, r, FROM) !== numberAt(records, r, TO)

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

/** Pushes record `r` of `records` at the end of `log`. */
const copy = (log: Records, records: Records, r: number) =>
  push(
    log,
    records.actions[r],
    numberAt(records, r, FROM),
    numberAt(records, r, TO),
    numberAt(records, r, WEIGHT),
    numberAt(records, r, LAYER),
    numberAt(records, r, KIND),
  )

/** Opens a group of `kind` (`UPDATE`, `SEEK`) at the end of `log`: the record that heads it. */
export function openGroup(log: Log, kind: number) {
  const head = log.actions.length
  push(log, null, 0, 0, 0, 0, kind)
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
 *  — the stretch it passed, for its events and root motion, with the weight it counts and the layer
 *  it stands in, and its end, to tell after them. */
export function moveHeld(log: Log, action: Action, seconds: number) {
  const from = action.time,
    ended = advance(action, seconds)
  if (walksClip(action) || (ended && action.onFinished))
    push(log, action, from, action.time, fadedWeight(action), action.layer, ended ? ENDED : PASSED)
}

/** Logs `action`, posed by a seek, at the time it stands at, into the seek's group of `log`. */
export const logPosed = (log: Log, action: Action) => push(log, action, 0, action.time, 0, 0, 0)

/** Closes the group `head` heads, the last of `log`: one that tells and poses nothing is dropped —
 *  clocks that stood still pass nothing, their weights blend no move —, a seek that poses the
 *  actions the seek before posed replaces it (`replaces`), any other is kept, every update its own
 *  group, so the walk tells and moves as update by update; past `MAX_GROUPS` they merge two by two
 *  (`halve`). */
export function closeGroup(log: Log, head: number) {
  const seek = numberAt(log, head, KIND) === SEEK
  if (seek ? log.actions.length > head + 1 && !replaces(log, head) : tells(log, head)) {
    log.seeks ||= seek
    if (++log.groups > MAX_GROUPS) halve(log)
    return
  }
  log.actions.length = head
  log.numbers.length = head * LOG_STRIDE
}

/** Whether the update whose group `head` heads, the last of `log`, tells anything: a clock that
 *  moved, an end. */
function tells(log: Log, head: number) {
  for (let r = head + 1; r < log.actions.length; r++)
    if (moved(log, r) || numberAt(log, r, KIND) !== PASSED) return true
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
  if (last < 0 || actions[last] !== null || numberAt(log, last, KIND) !== SEEK) return false
  for (let k = 1; k < size; k++) if (actions[last + k] !== actions[head + k]) return false
  for (let k = 1; k < size; k++)
    numbers[(last + k) * LOG_STRIDE + TO] = numbers[(head + k) * LOG_STRIDE + TO]
  return true
}

/**
 * Merges the groups of `log` two by two, each with the next of its kind, where the later stood
 * (`mergeUpdates`, `mergeSeeks`): a log past `MAX_GROUPS` keeps half as many, each the span of two,
 * so its size and the error of its root motion stay bounded however long it waits. A seek and an
 * update walked in another order tell and move the same: an update poses nothing once walked.
 */
function halve(log: Log) {
  const old: Records = { actions: log.actions, numbers: log.numbers }
  log.actions = []
  log.numbers = []
  log.groups = 0
  let update = -1,
    seek = -1
  for (let head = 0; head < old.actions.length; head = groupEnd(old, head)) {
    if (numberAt(old, head, KIND) === SEEK) {
      if (seek >= 0) mergeSeeks(log, old, seek, head)
      seek = seek >= 0 ? -1 : head
    } else {
      if (update >= 0) mergeUpdates(log, old, update, head)
      update = update >= 0 ? -1 : head
    }
  }
  // One more than `MAX_GROUPS`, odd, leaves one group alone at most, of one kind or the other.
  if (update >= 0) copyGroup(log, old, update)
  if (seek >= 0) copyGroup(log, old, seek)
}

/** Copies the group `head` heads in `old` to the end of `log`. */
function copyGroup(log: Log, old: Records, head: number) {
  const end = groupEnd(old, head)
  for (let r = head; r < end; r++) copy(log, old, r)
  log.groups++
}

/** The record of `old` from `from` up to `to` whose action is `action`, -1 for none. */
function find(old: Records, action: Action | null, from: number, to: number) {
  for (let r = from; r < to; r++) if (old.actions[r] === action) return r
  return -1
}

/**
 * Merges the updates whose groups `a` and `b` head in `old`, `a` first, into one group at the end
 * of `log`: each action's records in turn, `a`'s then `b`'s — every stretch and end kept, told
 * action by action —, a stretch that goes on from the one before it at the same layer joined to it
 * (`join`).
 */
function mergeUpdates(log: Log, old: Records, a: number, b: number) {
  openGroup(log, UPDATE)
  const aEnd = groupEnd(old, a),
    bEnd = groupEnd(old, b)
  for (let r = a + 1; r < aEnd; r = runEnd(old, r, aEnd)) {
    join(log, old, r, runEnd(old, r, aEnd))
    const s = find(old, old.actions[r], b + 1, bEnd)
    if (s >= 0) join(log, old, s, runEnd(old, s, bEnd))
  }
  for (let r = b + 1; r < bEnd; r = runEnd(old, r, bEnd))
    if (find(old, old.actions[r], a + 1, aEnd) < 0) join(log, old, r, runEnd(old, r, bEnd))
  log.groups++
}

/**
 * Pushes the records of `old` from `from` up to `to`, one action's, at the end of `log`; one whose
 * stretch goes on from the stretch `log` ends with — the same action's, at the same layer, which a
 * fade out's end never is (`stepFades`), after a stretch that did not end it — joins it: one walk
 * of the longer stretch tells the same events, laps and end as the two (`walkClip` splits it where
 * they split), counting the mean of their weights.
 */
function join(log: Log, old: Records, from: number, to: number) {
  const numbers = log.numbers
  for (let r = from; r < to; r++) {
    const last = log.actions.length - 1,
      at = last * LOG_STRIDE
    if (
      log.actions[last] !== old.actions[r] ||
      numbers[at + KIND] !== PASSED ||
      numbers[at + TO] !== numberAt(old, r, FROM) ||
      numbers[at + LAYER] !== numberAt(old, r, LAYER)
    ) {
      copy(log, old, r)
      continue
    }
    numbers[at + TO] = numberAt(old, r, TO)
    numbers[at + WEIGHT] = (numbers[at + WEIGHT] + numberAt(old, r, WEIGHT)) / 2
    numbers[at + KIND] = numberAt(old, r, KIND)
  }
}

/** Merges the seeks whose groups `a` and `b` head in `old`, `a` first, into one group at the end of
 *  `log`: `b`'s actions at their times, and `a`'s that `b` did not pose, posed together. */
function mergeSeeks(log: Log, old: Records, a: number, b: number) {
  openGroup(log, SEEK)
  const aEnd = groupEnd(old, a),
    bEnd = groupEnd(old, b)
  for (let r = b + 1; r < bEnd; r++) copy(log, old, r)
  for (let r = a + 1; r < aEnd; r++)
    if (find(old, old.actions[r], b + 1, bEnd) < 0) copy(log, old, r)
  log.groups++
}
