// What an action tells of its clip's events over one move of its clock (`actionTime.ts`), as
// Unreal's `TriggerAnimNotifies` does each frame, in its order within each stretch of the move:
// each instant the stretch passes (`Action.onEvent`, a notify), in the clock's order; then each
// window open (`ClipEvent.duration`, a notify state) the stretch no longer meets closed
// (`onEventEnd`, its `NotifyEnd`); then each window the stretch overlaps opened unless it is open
// already (its `NotifyBegin`), in the order the clock enters them — forward at their start,
// backward at their end —: Unreal's `GetAnimNotifiesFromDeltaPositions` gathers a notify state
// whose span the frame's range meets, however the clock came inside it: a seek, a play from its
// middle, a fade in, a weight back above the threshold, a blend's new leader. Once the move is done,
// each window open that does not hold the clock where it stands is closed (`leaveWindows`), the
// diff of Unreal's `ActiveAnimNotifyState`: a window a repeat's seam passes through stays open. A
// listener that stops the action ends what the move tells, as a montage Unreal stops gathers no
// more notifies (`FAnimMontageInstance::Advance` runs while `bPlaying`). An action that counts for
// nothing tells none and overlaps no window, as Unreal fires a notify at its weight threshold and
// above alone. The windows open are kept on the action, the first `Action._opened` of
// `Action._open`, made the first time one opens and never shrunk: a clip with none makes nothing,
// nor does a close. The core mixer reaches the closes through `richUpdate.leave`: only this family
// opens a window.
import type { Action } from './mixer.ts'
import { isWindow, windowEnd, type ClipEvent } from './clip.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'

/** A window of a clip: an event that lasts (`isWindow`). */
type ClipWindow = ClipEvent & { readonly duration: number }

/** The weight by its fade an action tells its events from: Unreal's `ZERO_ANIMWEIGHT_THRESH`, a
 *  notify's default `TriggerWeightThreshold`, which a notify passes at that weight and above
 *  (`AnimNotifyQueue.cpp`'s `TriggerWeightThreshold <= InstanceWeight`). */
const TELLING_WEIGHT = 1e-5

/** Whether a move of `action`'s clock tells its clip's events: it has some, a listener hears them
 *  and its weight by its fade is `TELLING_WEIGHT` or more. */
export const tellsEvents = (action: Action) =>
  !!action.clip.events &&
  !!(action.onEvent || action.onEventEnd) &&
  TELLING_WEIGHT <= action.weight * action._fade

/** Whether a listener stopped `action` during a move it began playing (`was`): a graph's leader
 *  moves before it plays, so a clock not playing alone says nothing. */
export const stopped = (action: Action, was: boolean) => was && !action.playingNow

/** Whether a stretch of the clock from `a` to `b` crosses the instant `t`: forward at `a ≤ t < b`,
 *  backward at `b < t ≤ a` — one where the clock starts is told, one where it arrives waits for the
 *  next move —, and at `b` itself when the stretch is `closed` (a once action's end, a seam). */
const crosses = (t: number, a: number, b: number, closed: boolean) =>
  (b >= a ? t >= a && t < b : t > b && t <= a) || (closed && t === b)

/** Whether a stretch forward from `a` to `b` meets the window from `start` to `end`: Unreal's
 *  `NotifyStartTime <= CurrentPosition && NotifyEndTime > PreviousPosition`; for `a` = `b`, whether
 *  it holds the clock there, from its start up to its end. */
const meetsForward = (start: number, end: number, a: number, b: number) => start <= b && end > a

/** Whether a stretch backward from `a` to `b` meets the window from `start` to `end`: Unreal's
 *  `NotifyStartTime < PreviousPosition && NotifyEndTime >= CurrentPosition`; for `a` = `b`,
 *  whether it holds the clock there, from its end down to its start. */
const meetsBackward = (start: number, end: number, a: number, b: number) => start < a && end >= b

/** Whether `event` is among the windows `action` holds open. */
function isOpen(action: Action, event: ClipEvent) {
  for (let i = 0; i < action._opened; i++) if (action._open![i] === event) return true
  return false
}

/**
 * Closes each window of `action`'s clip it holds open that a stretch of its clock from clip time
 * `a` to `b`, going `back` or forward, does not meet — for `b` = `a`, that does not hold the clock
 * there —, in the order they opened, told to `onEventEnd`, as Unreal ends each notify state its
 * frame no longer gathers: each taken out of `_open` in place, the later ones moved down, before it
 * is told. No time — a stop, a scrub, a graph's leader let go, a move that tells nothing — closes
 * them all.
 */
export function endWindows(action: Action, back = false, a = NaN, b = a) {
  const windows = action._open!,
    length = action.clip.duration,
    meets = back ? meetsBackward : meetsForward
  for (let i = 0; i < action._opened;) {
    const event = windows[i]
    if (meets(event.time, windowEnd(event, length), a, b)) {
      i++
      continue
    }
    windows.copyWithin(i, i + 1, action._opened)
    action._opened--
    action.onEventEnd?.(event.name, action)
  }
}

/** Closes the windows of `action`'s clip open that do not hold its clock where it stands at `to`
 *  seconds of its time (`endWindows`), its time going `back` there or forward: at the clip time of
 *  `to` by its loop mode, the clip's clock going the other way in a ping-pong's turned lap; all of
 *  them for no time (`NaN`). The end of a move that tells its events (`actionTime.ts`), going its
 *  own way, and of a seek, going the way the action plays: a window it lands in stays open, as
 *  Unreal's `SetPosition` sets the time alone and the next frame keeps each notify state its range
 *  meets. */
export function leaveWindows(action: Action, to: number, back: boolean) {
  if (!action._opened) return
  const d = action.clip.duration
  if (action.loop === 'once') return endWindows(action, back, clamp(to, 0, d))
  const lap = Math.floor(to / d),
    at = to - lap * d,
    turned = action.loop === 'pingpong' && lap % 2 !== 0
  endWindows(action, turned !== back, turned ? d - at : at)
}

/** The window of `action`'s clip a stretch from `a` to `b` meets, not open, that the clock enters
 *  next after the window `after` (`null` for the first): forward at its start, the earliest; going
 *  `back` at its end, the latest — by the list's order at one time —; none once there is none. Each
 *  comes once a stretch, so a listener closing the window it is told of never opens it again. */
function entered(action: Action, a: number, b: number, back: boolean, after: ClipWindow | null) {
  const events = action.clip.events!,
    length = action.clip.duration,
    meets = back ? meetsBackward : meetsForward,
    from = after ? events.indexOf(after) : -1,
    last = !after ? Infinity : back ? windowEnd(after, length) : -after.time
  let next: ClipWindow | null = null,
    entry = -Infinity
  for (let k = 0; k < events.length; k++) {
    const event = events[k]
    if (!isWindow(event)) continue
    const end = windowEnd(event, length),
      at = back ? end : -event.time
    const later = at < last || (at === last && k > from)
    if (later && at > entry && meets(event.time, end, a, b) && !isOpen(action, event)) {
      next = event
      entry = at
    }
  }
  return next
}

/** Opens the window `event` on `action`, written after the open ones (`Action._opened`), into the
 *  list's room where it has some, and tells it to `onEvent`. */
function open(action: Action, event: ClipWindow) {
  const windows = (action._open ??= [])
  windows[action._opened++] = event
  action.onEvent?.(event.name, action)
}

/**
 * Tells the events of `action`'s clip a stretch of its clock from clip time `a` to `b` meets,
 * either way, in Unreal's order: each instant it crosses (`crosses`) — forward in the clock's
 * order, backward from the latest down —; then each window open it does not meet closed
 * (`endWindows`); then each window it meets that is not open opened (`open`), in the order the
 * clock enters them (`entered`). A listener stopping the action it found playing (`was`,
 * `stopped`) ends the telling. Who closes the windows the stretch leaves is the move
 * (`leaveWindows`).
 */
export function tellEvents(action: Action, a: number, b: number, closed: boolean, was: boolean) {
  const events = action.clip.events!,
    back = b < a,
    step = back ? -1 : 1
  for (let k = back ? events.length - 1 : 0; k >= 0 && k < events.length; k += step) {
    const event = events[k]
    if (isWindow(event) || !crosses(event.time, a, b, closed)) continue
    action.onEvent?.(event.name, action)
    if (stopped(action, was)) return
  }
  endWindows(action, back, a, b)
  let next = entered(action, a, b, back, null)
  while (next && !stopped(action, was)) {
    open(action, next)
    next = entered(action, a, b, back, next)
  }
}
