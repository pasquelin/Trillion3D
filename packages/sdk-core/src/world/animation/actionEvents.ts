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
// The walk reads a clip's events as numbers made once a clip (`marksOf`), never the page's event
// objects, whose shapes differ — an instant with no `duration`, one with —, and its stretch from
// `handed` (`handOver.ts`): no number crosses a call. The windows open are kept on the action, by
// their ranks, the first `Action._opened` of `Action._open`, made the first time one opens and
// never shrunk: a clip with none makes nothing, nor does a close. The core mixer reaches the closes
// through `richUpdate.leave`: only this family opens a window.
import type { Action } from './mixer.ts'
import { isWindow, type Clip } from './clip.ts'
import { ENDS, EVENTS, PINGPONG, REPEAT, modeOf, tell, told } from './mixerLog.ts'
import { flush } from './actionTell.ts'
import { COUNTED, START, STOP, UNTIL, handed } from './handOver.ts'

/** The weight by its fade an action tells its events from: Unreal's `ZERO_ANIMWEIGHT_THRESH`, a
 *  notify's default `TriggerWeightThreshold`, which a notify passes at that weight and above
 *  (`AnimNotifyQueue.cpp`'s `TriggerWeightThreshold <= InstanceWeight`). */
const TELLING_WEIGHT = 1e-5

/** Whether a move of `action`'s clock tells its clip's events: it has some, its listeners as it
 *  moved (`mode`, `modeOf`) hear them or their windows' closes, and the weight it counted, by its
 *  fade (`handed[COUNTED]`, logged with the move), is `TELLING_WEIGHT` or more. */
export const tellsEvents = (action: Action, mode: number) =>
  !!action.clip.events && (mode & (EVENTS | ENDS)) !== 0 && TELLING_WEIGHT <= handed[COUNTED]

/** The numbers an event takes in its clip's marks (`marksOf`): where it starts, where it ends, and
 *  1 for a window, 0 for an instant. */
const MARK = 3

/** Each clip's marks, made the first time an action walks its events. */
const clipMarks = new WeakMap<Clip, Float64Array>()

/**
 * The events of `action`'s clip as its walk reads them (`Action._marks`), made once a clip and
 * kept, a clip's events as it was made: each event's start and end, at the clip's end at most —
 * one past it standing there, as the compiler moves it (Unreal's `ClampNotifiesAtEndOfSequence`),
 * told as each lap ends rather than never —, and whether it is a window (`isWindow`). Three numbers
 * an event, found by the clip on an action's first walk and kept on the action for the next.
 */
function marksOf(action: Action) {
  if (action._marks) return action._marks
  const clip = action.clip
  let marks = clipMarks.get(clip)
  if (!marks) {
    const events = clip.events ?? [],
      length = clip.duration
    marks = new Float64Array(events.length * MARK)
    for (let k = 0; k < events.length; k++) {
      const { time, duration } = events[k]
      marks[k * MARK] = Math.min(time, length)
      marks[k * MARK + 1] = Math.min(time + (duration ?? 0), length)
      marks[k * MARK + 2] = isWindow(events[k]) ? 1 : 0
    }
    clipMarks.set(clip, marks)
  }
  return (action._marks = marks)
}

/** Whether the event of rank `k` in `marks` is a window. */
const lasts = (marks: Float64Array, k: number) => marks[k * MARK + 2] !== 0

/** The lap of a clip, repeated, a clock at `handed[at]` seconds stands in (`handOver.ts`), the clip
 *  `action`'s: forward as its pose reads it (`placeInClip`), `Math.floor(time / d)` — but the lap
 *  before where that quotient rounds up onto a lap the clock has not reached, the pose then at the
 *  end of the lap before —; `back`, the lap whose end it holds — a clock going backwards that lands
 *  on a seam has left the lap above —, `Math.ceil(time / d) − 1`, the lap after where that quotient
 *  rounds down. The walk of a move, the close of its windows and the pose stand on the same side of
 *  a seam. */
export function lapOf(action: Action, at: number, back: boolean) {
  const time = handed[at],
    d = action.clip.duration
  if (!back) {
    const lap = Math.floor(time / d)
    return time - lap * d < 0 ? lap - 1 : lap
  }
  // `ceilDiv`'s expression (`handOver.ts`).
  // eslint-disable-next-line no-restricted-syntax -- no call on a frame's path (handOver.ts)
  const lap = Math.ceil(time / d) - 1
  return time - lap * d > d ? lap + 1 : lap
}

/** Whether the stretch of the clock from clip time `handed[START]` to `handed[STOP]` crosses the
 *  instant of rank `k` in `marks`, at its start: forward at `a ≤ t < b`, backward at `b < t ≤ a` —
 *  one where the clock starts is told, one where it arrives waits for the next move —, and at `b`
 *  itself when the stretch is `closed` (a once action's end, a seam). */
function crosses(marks: Float64Array, k: number, closed: boolean) {
  const a = handed[START],
    b = handed[STOP],
    t = marks[k * MARK]
  return (b >= a ? t >= a && t < b : t > b && t <= a) || (closed && t === b)
}

/** Whether the stretch of the clock from clip time `handed[START]` to `handed[STOP]`, going `back`
 *  or forward, meets the window of rank `k` in `marks`, from its start to its end: forward Unreal's
 *  `NotifyStartTime <= CurrentPosition && NotifyEndTime > PreviousPosition`, backward its
 *  `NotifyStartTime < PreviousPosition && NotifyEndTime >= CurrentPosition`; for a stretch of no
 *  length, whether it holds the clock there. */
function meets(marks: Float64Array, k: number, back: boolean) {
  const a = handed[START],
    b = handed[STOP],
    start = marks[k * MARK],
    end = marks[k * MARK + 1]
  return back ? start < a && end >= b : start <= b && end > a
}

/** Whether the window of rank `k` is among those `action` holds open. */
function isOpen(action: Action, k: number) {
  for (let i = 0; i < action._opened; i++) if (action._open![i] === k) return true
  return false
}

/**
 * Closes each window of `action`'s clip it holds open that the stretch of its clock from clip time
 * `handed[START]` to `handed[STOP]`, going `back` or forward, does not meet — for a stretch of no
 * length, that does not hold the clock there —, in the order they opened, told to `onEventEnd`, as
 * Unreal ends each notify state its frame no longer gathers: each taken out of `_open` in place,
 * the later ones moved down, and held for its listener (`tell`) — `heard`, the one it had where that
 * changed since, else its own as it stands when told —, told at once outside an update (`flush`).
 * No stretch (`timed` false) — a stop, a pause, a scrub, a graph's leader let go, a move that tells
 * nothing — closes them all.
 */
export function endWindows(
  action: Action,
  back = false,
  timed = false,
  heard: Action['onEventEnd'] = null,
) {
  const windows = action._open!,
    events = action.clip.events!,
    from = told.count
  for (let i = 0; i < action._opened;) {
    const k = windows[i]
    if (timed && meets(marksOf(action), k, back)) {
      i++
      continue
    }
    windows.copyWithin(i, i + 1, action._opened)
    action._opened--
    if (heard ?? action.onEventEnd) tell(action, events[k], heard)
  }
  flush(from)
}

/** Closes the windows of `action`'s clip open that do not hold its clock where it stands at
 *  `handed[UNTIL]` seconds of its time (`endWindows`), its time going `back` there or forward: at
 *  the clip time of that by the loop `mode` gives (`modeOf`, the action's own by default), in the
 *  lap the clock stands in (`lapOf`), the clip's clock going the other way in a ping-pong's turned
 *  lap; all of them for no time (`NaN`, a stop's). The end of a move that tells its events
 *  (`actionTime.ts`), going its own way, and of a seek, going the way the action plays: a window it
 *  lands in stays open, as Unreal's `SetPosition` sets the time alone and the next frame keeps each
 *  notify state its range meets. */
export function leaveWindows(action: Action, back: boolean, mode = modeOf(action)) {
  if (!action._opened) return
  const to = handed[UNTIL],
    d = action.clip.duration
  // No time, `NaN`, the one number unequal to itself: told by a compare, no call (`handOver.ts`).
  if (to !== to) return endWindows(action)
  if (!(mode & (REPEAT | PINGPONG))) {
    // `clamp`'s expression (`handOver.ts`).
    // eslint-disable-next-line no-restricted-syntax -- no call on a frame's path (handOver.ts)
    handed[START] = handed[STOP] = Math.min(d, Math.max(0, to))
    return endWindows(action, back, true)
  }
  const lap = lapOf(action, UNTIL, back),
    at = to - lap * d,
    turned = (mode & PINGPONG) !== 0 && lap % 2 !== 0
  handed[START] = handed[STOP] = turned ? d - at : at
  endWindows(action, turned !== back, true)
}

/** Opens the window of rank `k` on `action`, written after the open ones (`Action._opened`), into
 *  the list's room where it has some, and holds it for `onEvent` where `mode` listens (`tell`). */
function open(action: Action, k: number, mode: number) {
  const windows = (action._open ??= [])
  windows[action._opened++] = k
  if (mode & EVENTS) tell(action, action.clip.events![k].name)
}

/** The rank in `action`'s clip's events of the window the stretch backward (`handed[START]` down to
 *  `handed[STOP]`) meets, not open, that the clock enters next — at its end, the latest — after the
 *  window of rank `after` (-1 for the first), by the list's order at one end; -1 once there is none.
 *  Each comes once a stretch. */
function enteredBack(action: Action, marks: Float64Array, after: number) {
  const count = marks.length / MARK,
    last = after < 0 ? Infinity : marks[after * MARK + 1]
  let next = -1,
    entry = -Infinity
  for (let k = 0; k < count; k++) {
    if (!lasts(marks, k) || !meets(marks, k, true) || isOpen(action, k)) continue
    const end = marks[k * MARK + 1]
    if ((end < last || (end === last && k > after)) && end > entry) {
      next = k
      entry = end
    }
  }
  return next
}

/** Opens each window of `action`'s clip the stretch from `handed[START]` to `handed[STOP]`, going
 *  `back` or forward, meets and that is not open, in the order the clock enters them: forward by the
 *  list's — its events by time, each entered at its start —, backward at their end, the latest first
 *  (`enteredBack`). */
function openWindows(action: Action, back: boolean, mode: number) {
  const marks = marksOf(action)
  if (back) {
    let k = -1
    while ((k = enteredBack(action, marks, k)) >= 0) open(action, k, mode)
    return
  }
  for (let k = 0; k < marks.length / MARK; k++)
    if (lasts(marks, k) && meets(marks, k, false) && !isOpen(action, k)) open(action, k, mode)
}

/**
 * Tells the events of `action`'s clip the stretch of its clock from clip time `handed[START]` to
 * `handed[STOP]` meets, either way, in Unreal's order (`TriggerAnimNotifies`): each instant it
 * crosses (`crosses`) — forward in the clock's order, backward from the latest down —, where `mode`
 * listens to them; then each window open it does not meet closed (`endWindows`); then each window it
 * meets that is not open opened (`openWindows`). All of it held until the update ends
 * (`actionTell.ts`). Who closes the windows the stretch leaves is the move (`leaveWindows`).
 */
export function tellEvents(action: Action, closed: boolean, mode: number) {
  const a = handed[START],
    b = handed[STOP],
    events = action.clip.events!,
    marks = marksOf(action),
    back = b < a,
    step = back ? -1 : 1
  if (mode & EVENTS)
    for (let k = back ? events.length - 1 : 0; k >= 0 && k < events.length; k += step)
      if (!lasts(marks, k) && crosses(marks, k, closed)) tell(action, events[k].name)
  if (action._opened) endWindows(action, back, true)
  // A close told at once outside an update (`flush`) may have moved another clock meanwhile.
  handed[START] = a
  handed[STOP] = b
  openWindows(action, back, mode)
}
