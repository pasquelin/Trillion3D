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
// diff of Unreal's `ActiveAnimNotifyState`: a window a repeat's seam passes through stays open.
// What it tells is held until its update ended (`actionTell.ts`), as Unreal queues its notifies:
// a listener that stops the action then finds the move whole, as one that stops a montage from
// its notify, which Unreal dispatches once the montage advanced. An action that counted for
// nothing tells none and overlaps no window, as Unreal fires a notify at its weight threshold and
// above alone. A move is walked by the loop, the listeners and the weight its action had as it
// moved (`modeOf`, `mixerLog.ts`), one an update logged while the rich update was on its way too.
// The windows open are kept on the action, the first `Action._opened` of `Action._open`, made the
// first time one opens and never shrunk: a clip with none makes nothing, nor does a close. The
// core mixer reaches the closes through `richUpdate.leave`: only this family opens a window.
import type { Action } from './mixer.ts'
import type { ClipEvent, ClipWindow } from './clip.ts'
import { ENDS, EVENTS, PINGPONG, REPEAT, modeOf, tell, told } from './mixerLog.ts'
import { flush } from './actionTell.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'

/** Whether `event` is a window (a notify state): it lasts, its `duration` above 0. */
export const isWindow = (event: ClipEvent): event is ClipWindow => (event.duration ?? 0) > 0

/** Where `event` of a clip of `length` seconds stands: at its time, the clip's end at most, as the
 *  compiler moves one past that end onto it (Unreal's `ClampNotifiesAtEndOfSequence`), so it is
 *  told as each lap ends rather than never. */
const startOf = (event: ClipEvent, length: number) => Math.min(event.time, length)

/** Where the window `event` (`ClipEvent.duration`) of a clip of `length` seconds ends: at the
 *  clip's end at most, as Unreal clamps a notify state to its sequence. */
const windowEnd = (event: ClipWindow, length: number) =>
  Math.min(event.time + event.duration, length)

/** The weight by its fade an action tells its events from: Unreal's `ZERO_ANIMWEIGHT_THRESH`, a
 *  notify's default `TriggerWeightThreshold`, which a notify passes at that weight and above
 *  (`AnimNotifyQueue.cpp`'s `TriggerWeightThreshold <= InstanceWeight`). */
const TELLING_WEIGHT = 1e-5

/** Whether a move of `action`'s clock tells its clip's events: it has some, its listeners as it
 *  moved (`mode`, `modeOf`) hear them or their windows' closes, and the weight it counted, by its
 *  fade (`weight`, logged with the move), is `TELLING_WEIGHT` or more. */
export const tellsEvents = (action: Action, mode: number, weight: number) =>
  !!action.clip.events && (mode & (EVENTS | ENDS)) !== 0 && TELLING_WEIGHT <= weight

/** The lap of a clip `d` seconds long, repeated, a clock at `time` stands in: forward as its pose
 *  reads it (`clipTimeOf`), `Math.floor(time / d)` — but the lap before where that quotient rounds
 *  up onto a lap the clock has not reached, the pose then at the end of the lap before —; `back`,
 *  the lap whose end it holds — a clock going backwards that lands on a seam has left the lap above
 *  —, `Math.ceil(time / d) − 1`, the lap after where that quotient rounds down. The walk of a move,
 *  the close of its windows and the pose stand on the same side of a seam. */
export function lapOf(time: number, d: number, back = false) {
  if (!back) {
    const lap = Math.floor(time / d)
    return time - lap * d < 0 ? lap - 1 : lap
  }
  const lap = Math.ceil(time / d) - 1
  return time - lap * d > d ? lap + 1 : lap
}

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
 * frame no longer gathers: each taken out of `_open` in place, the later ones moved down, and held
 * for its listener (`tell`) — `heard`, the one it had where that changed since, else its own as
 * it stands when told —, told at once outside an update (`flush`). No time — a stop, a pause, a
 * scrub, a graph's leader let go, a move that tells nothing — closes them all.
 */
export function endWindows(
  action: Action,
  back = false,
  a = NaN,
  b = a,
  heard: Action['onEventEnd'] = null,
) {
  const windows = action._open!,
    length = action.clip.duration,
    meets = back ? meetsBackward : meetsForward,
    from = told.count
  for (let i = 0; i < action._opened;) {
    const event = windows[i]
    if (meets(startOf(event, length), windowEnd(event, length), a, b)) {
      i++
      continue
    }
    windows.copyWithin(i, i + 1, action._opened)
    action._opened--
    if (heard ?? action.onEventEnd) tell(action, event, heard)
  }
  flush(from)
}

/** Closes the windows of `action`'s clip open that do not hold its clock where it stands at `to`
 *  seconds of its time (`endWindows`), its time going `back` there or forward: at the clip time of
 *  `to` by the loop `mode` gives (`modeOf`, the action's own by default), in the lap the clock
 *  stands in (`lapOf`), the clip's clock going the other way in a ping-pong's turned lap; all of
 *  them for no time (`NaN`). The end of a move that tells its events (`actionTime.ts`), going its
 *  own way, and of a seek, going the way the action plays: a window it lands in stays open, as
 *  Unreal's `SetPosition` sets the time alone and the next frame keeps each notify state its range
 *  meets. */
export function leaveWindows(action: Action, to: number, back: boolean, mode = modeOf(action)) {
  if (!action._opened) return
  const d = action.clip.duration
  if (!(mode & (REPEAT | PINGPONG))) return endWindows(action, back, clamp(to, 0, d))
  const lap = lapOf(to, d, back),
    at = to - lap * d,
    turned = (mode & PINGPONG) !== 0 && lap % 2 !== 0
  endWindows(action, turned !== back, turned ? d - at : at)
}

/** Opens the window `event` on `action`, written after the open ones (`Action._opened`), into the
 *  list's room where it has some, and holds it for `onEvent` where `mode` listens (`tell`). */
function open(action: Action, event: ClipWindow, mode: number) {
  const windows = (action._open ??= [])
  windows[action._opened++] = event
  if (mode & EVENTS) tell(action, event.name)
}

/** The rank in `action`'s clip's events of the window a stretch backward from `a` to `b` meets,
 *  not open, that the clock enters next — at its end, the latest — after the window of end `last`
 *  and rank `after` (`Infinity` and -1 for the first), by the list's order at one end; -1 once
 *  there is none. Each comes once a stretch. */
function enteredBack(action: Action, a: number, b: number, last: number, after: number) {
  const events = action.clip.events!,
    length = action.clip.duration
  let next = -1,
    entry = -Infinity
  for (let k = 0; k < events.length; k++) {
    const event = events[k]
    if (!isWindow(event)) continue
    const end = windowEnd(event, length)
    const later = end < last || (end === last && k > after)
    const enters = meetsBackward(startOf(event, length), end, a, b)
    if (later && end > entry && enters && !isOpen(action, event)) {
      next = k
      entry = end
    }
  }
  return next
}

/** Opens each window of `action`'s clip a stretch from `a` to `b`, going `back` or forward, meets
 *  and that is not open, in the order the clock enters them: forward by the list's — its events by
 *  time, each entered at its start —, backward at their end, the latest first (`enteredBack`). */
function openWindows(action: Action, a: number, b: number, back: boolean, mode: number) {
  const events = action.clip.events!,
    length = action.clip.duration
  if (!back) {
    for (let k = 0; k < events.length; k++) {
      const event = events[k]
      if (!isWindow(event)) continue
      if (!meetsForward(startOf(event, length), windowEnd(event, length), a, b)) continue
      if (!isOpen(action, event)) open(action, event, mode)
    }
    return
  }
  let last = Infinity,
    k = -1
  while ((k = enteredBack(action, a, b, last, k)) >= 0) {
    const window = events[k] as ClipWindow
    last = windowEnd(window, length)
    open(action, window, mode)
  }
}

/**
 * Tells the events of `action`'s clip a stretch of its clock from clip time `a` to `b` meets,
 * either way, in Unreal's order (`TriggerAnimNotifies`): each instant it crosses (`crosses`) —
 * forward in the clock's order, backward from the latest down —, where `mode` listens to them;
 * then each window open it does not meet closed (`endWindows`); then each window it meets that is
 * not open opened (`openWindows`). All of it held until the update ends (`actionTell.ts`). Who
 * closes the windows the stretch leaves is the move (`leaveWindows`).
 */
export function tellEvents(action: Action, a: number, b: number, closed: boolean, mode: number) {
  const events = action.clip.events!,
    length = action.clip.duration,
    back = b < a,
    step = back ? -1 : 1
  if (mode & EVENTS)
    for (let k = back ? events.length - 1 : 0; k >= 0 && k < events.length; k += step) {
      const event = events[k]
      if (isWindow(event) || !crosses(startOf(event, length), a, b, closed)) continue
      tell(action, event.name)
    }
  if (action._opened) endWindows(action, back, a, b)
  openWindows(action, a, b, back, mode)
}
