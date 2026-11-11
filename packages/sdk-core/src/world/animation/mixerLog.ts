// MIXER LOG: an action's fade and clock stepped as the mixers' update of layers, masks and root
// motion steps them (`mixerRich.ts`, not in the CDN core), the plain update's clock with them
// (`advance`), and what a mixer leaves that update while it is on its way (`Mixer._log`): each
// update's stretches, ends and weights, each seek a layer or a mask waits on, in the order they
// were made. Once it arrived that update walks them in that order (`walkLog`), so its world lands
// where one that had it all along stands.
import type { Action, Mixer } from './mixer.ts'
import { rootTakeOf } from './rootTake.ts'

/** Whether `action` walks the stretches its clock passes (`actionTime.ts`): it listens to its
 *  events or laps, or takes root motion. */
export const walksClip = (action: Action) =>
  Boolean(action.onEvent || action.onLoop || action.rootMotion)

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
      else if (action.onFinished) push(log, action, 0, 0, 0, FADED)
    }
    fading ||= action._fadeRate !== 0
    held ||= action._fade !== 1
  }
  if (fading || held) mixer._pending = true
  return fading
}

/** The numbers of a record of the log (`Log`), at these offsets: where its action's clock stood
 *  and where the update took it — a seek's time, at `TO` —, the weight it counted (`fadedWeight`),
 *  and the record's kind. */
export const LOG_STRIDE = 4
export const FROM = 0,
  TO = 1,
  WEIGHT = 2,
  KIND = 3
/** A record's kind: the head of an update's group or of a seek's; a stretch a clock passed, one
 *  that took a `'once'` action onto its end, a fade out's end; an action a seek posed. */
export const UPDATE = 0,
  SEEK = 1,
  ENDED = 3,
  FADED = 4
const PASSED = 2,
  POSED = 5

/** The groups a log keeps apart, at most, where folding one into the one before is not exact
 *  (`foldsInto`): about four seconds of updates at 60 a second, past any wait for the rich update
 *  in a page, whose frames wait for its family. */
const EXACT_GROUPS = 256

/** What a mixer leaves the rich update while it is on its way (`Mixer._log`), record by record —
 *  each one's action, none for a group's head, and its numbers (`LOG_STRIDE`) apart from them, so
 *  that no number is boxed —, and what folding reads. */
export type Log = {
  actions: (Action | null)[]
  numbers: number[]
  /** The record its last group kept starts at (its head), -1 before one. */ last: number
  /** How many groups it keeps. */ groups: number
  /** How many of them a seek's: a seek posed now is kept too while one waits. */ seeks: number
}

export const newLog = (): Log => ({ actions: [], numbers: [], last: -1, groups: 0, seeks: 0 })

function push(log: Log, action: Action | null, from: number, to: number, w: number, kind: number) {
  log.actions.push(action)
  log.numbers.push(from, to, w, kind)
}

/** Opens a group of `kind` (`UPDATE`, `SEEK`) at the end of `log`: the record that heads it. */
export function openGroup(log: Log, kind: number) {
  const head = log.actions.length
  push(log, null, 0, 0, 0, kind)
  return head
}

/** The record after the group `head` heads: the next group's head, or the log's end. */
export function groupEnd({ actions }: Log, head: number) {
  let end = head + 1
  while (end < actions.length && actions[end] !== null) end++
  return end
}

/** Moves `action`'s clock by `seconds` while the rich update is on its way, as that update moves it
 *  (`moveAction`): ended on its end (`advance`), and what that update would walk logged into `log`
 *  — the stretch it passed, for its events and root motion, with the weight it counts, and its end,
 *  to tell after them. */
export function moveHeld(log: Log, action: Action, seconds: number) {
  const from = action.time,
    ended = advance(action, seconds)
  if (walksClip(action) || (ended && action.onFinished))
    push(log, action, from, action.time, fadedWeight(action), ended ? ENDED : PASSED)
}

/** Logs `action`, posed by a seek, at the time it stands at, into the seek's group of `log`. */
export const logPosed = (log: Log, action: Action) =>
  push(log, action, action.time, action.time, 0, POSED)

/** Closes the group `head` heads, the last of `log`: one that tells and poses nothing is dropped —
 *  clocks that stood still pass nothing, their weights blend no move —, one that goes on from the
 *  group before folds into it (`foldsInto`), any other is kept. */
export function closeGroup(log: Log, head: number) {
  if (tells(log, head) && !foldsInto(log, head)) {
    log.last = head
    log.groups++
    if (log.numbers[head * LOG_STRIDE + KIND] === SEEK) log.seeks++
    return
  }
  log.actions.length = head
  log.numbers.length = head * LOG_STRIDE
}

/** Whether the group `head` heads tells or poses anything: a seek's poses an action, an update's
 *  moved a clock or ended an action. */
function tells({ actions, numbers }: Log, head: number) {
  if (numbers[head * LOG_STRIDE + KIND] === SEEK) return actions.length > head + 1
  for (let r = head + 1; r < actions.length; r++) {
    const at = r * LOG_STRIDE
    if (numbers[at + FROM] !== numbers[at + TO] || numbers[at + KIND] !== PASSED) return true
  }
  return false
}

/**
 * Folds the group `head` heads into the one before (`Log.last`) when it goes on from it record for
 * record, the same actions in the same order: a seek's poses them again, over the pose that one
 * wrote; an update's moves each on from where it stood, at the same weight, neither ending one —
 * one walk of the longer stretches tells the same events and laps (`walkClip` splits it where they
 * split) and moves a lone root take alike, its stretches composed as Unreal accumulates a montage's
 * ticks (`FRootMotionMovementParams::Accumulate`). Several root takes blend update by update: their
 * updates are kept apart up to `EXACT_GROUPS`, then folded as one longer update blends them. A log
 * left waiting for an update that never arrives stays as long as its actions. Whether it folded.
 */
function foldsInto(log: Log, head: number) {
  const { actions, numbers, last } = log,
    kind = numbers[head * LOG_STRIDE + KIND],
    size = actions.length - head
  if (last < 0 || numbers[last * LOG_STRIDE + KIND] !== kind || head - last !== size) return false
  let takes = 0
  for (let k = 1; k < size; k++) {
    const action = actions[head + k]!,
      at = (head + k) * LOG_STRIDE,
      was = (last + k) * LOG_STRIDE
    if (actions[last + k] !== action) return false
    if (kind === SEEK) continue
    if (
      numbers[at + KIND] !== PASSED ||
      numbers[was + KIND] !== PASSED ||
      numbers[was + TO] !== numbers[at + FROM] ||
      numbers[was + WEIGHT] !== numbers[at + WEIGHT]
    )
      return false
    if (numbers[at + WEIGHT] > 0 && rootTakeOf(action)) takes++
  }
  if (takes > 1 && log.groups < EXACT_GROUPS) return false
  for (let k = 1; k < size; k++)
    numbers[(last + k) * LOG_STRIDE + TO] = numbers[(head + k) * LOG_STRIDE + TO]
  return true
}
