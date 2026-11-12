// An action's clock moved by its mixer or by a graph, and what it passes on the way: the clip's
// events (`Action.onEvent`, `Action.onEventEnd`, Unreal's notifies and notify states,
// `actionEvents.ts`), its laps (`Action.onLoop`), its end (`Action.onFinished`), and the stretches
// of the clip its root motion is read over (`rootMotion.ts`). Only an action that walks its clip
// (`walksClip`: one that listens, takes root motion or holds a window open, which its move closes)
// walks its stretches: the others move their time alone. What the listeners are told is held
// until the update that passed it ends (`tell`, `actionTell.ts`), then told — its events, laps and
// closes, then its ends — as Unreal dispatches its notifies, then its montages' ends, once its
// update ended. Every time and weight a move hands on goes through `handed` (`handOver.ts`), never
// a call's arguments: a move each frame makes nothing.
import type { Action } from './mixer.ts'
import {
  END,
  LAP,
  LAPS,
  PINGPONG,
  REPEAT,
  endsAt,
  finish,
  modeOf,
  tell,
  walksClip,
  weighFaded,
} from './mixerLog.ts'
import { takeStretch } from './rootMotion.ts'
import { rootTakeOf, type RootTake } from './rootTake.ts'
import { endWindows, lapOf, leaveWindows, tellEvents, tellsEvents } from './actionEvents.ts'
import { COUNTED, GOAL, SINCE, START, STOP, UNTIL, handed } from './handOver.ts'

/**
 * Moves `action` to `handed[GOAL]` seconds of its own time and walks what it passed: each stretch
 * of the clip between two of its turning points — a lap's end, a ping-pong's turn, a once action's
 * end — as Unreal's `UAnimSequenceBase::GetAnimNotifies` splits a move at the loop. A `'once'`
 * action whose time moves onto its end stops there (`ends`), its fade and blend out ended with it,
 * told by `onFinished`; one that stands still at its end keeps playing, a held last pose. A driver
 * that ends its actions itself passes `ends` false (`animation.graph`); the mixer's update passes
 * the root take it samples (`take`), found once. A clock standing still keeps open only the windows
 * its action still tells (`tellsEvents`): a weight fallen to nothing or its listeners gone close
 * them, as a move would.
 */
export function moveAction(action: Action, ends = true, take = rootTakeOf(action)) {
  const from = action._time,
    to = handed[GOAL]
  if (to === from) {
    if (!action._opened) return
    weighFaded(action, COUNTED)
    if (!tellsEvents(action, modeOf(action))) endWindows(action)
    return
  }
  // Its time set to `handed[GOAL]` in place, as its setter sets it (`handOver.ts`).
  action._timeTo()
  // Read only of an action that walks: one that does not moves its time alone.
  if (walksClip(action)) {
    handed[SINCE] = from
    handed[UNTIL] = to
    weighFaded(action, COUNTED)
    walkStretch(action, modeOf(action), take)
  }
  if (!ends) return
  handed[SINCE] = from
  handed[UNTIL] = to
  if (!endsAt(action)) return
  finish(action)
  if (action.onFinished) tell(action, END)
}

/**
 * Walks the stretches of `action`'s clip from its time `handed[SINCE]` to `handed[UNTIL]` without
 * moving its clock, by the loop and the listeners `mode` says it had (`modeOf`) and the weight it
 * counted (its weight by its fade, `handed[COUNTED]`), the root motion of `take` taken: a clock's
 * move (`moveAction`), or one an update made while the rich update was on its way logged for it
 * (`Mixer._log`), walked once its clock stands elsewhere — a log's stretch may join many updates
 * (`joined`, `mixerLog.ts`'s `UPDATES`) and walks `MOST_LAPS` laps for each, as a move walks them.
 * Then closes the windows of its clip open that do not hold the clock where the stretch leaves it
 * (`leaveWindows`): all of them, told where a listener hears, for a move that tells nothing
 * (`tellsEvents`) — Unreal's diff of a frame's notify states.
 */
export function walkStretch(action: Action, mode: number, take: RootTake | null, joined = 1) {
  const from = handed[SINCE],
    to = handed[UNTIL],
    d = action.clip.duration
  if (!(d > 0)) return
  const tells = tellsEvents(action, mode)
  if (mode & (REPEAT | PINGPONG)) {
    if (tells || take || mode & LAPS) walkLaps(action, mode, tells, take, joined)
  } else if (tells || take) {
    // `clamp`'s expression (`handOver.ts`).
    /* eslint-disable no-restricted-syntax -- no call on a frame's path (handOver.ts) */
    const a = Math.min(d, Math.max(0, from)),
      b = Math.min(d, Math.max(0, to))
    /* eslint-enable no-restricted-syntax */
    handed[START] = a
    handed[STOP] = b
    // The end the move goes to is passed when it reaches it — the clip's end forward, its start
    // backward —: an event there is told then, as the clock stands there for good.
    if (a !== b) stretch(action, to > from ? to >= d : to <= 0, mode, tells, take)
  }
  if (!action._opened) return
  if (!tells) return endWindows(action)
  handed[UNTIL] = to
  leaveWindows(action, to < from, mode)
}

/** The most laps one update's move walks. Unreal gathers a move's notifies over 1 000 laps at
 *  most, its first ones (`UAnimSequenceBase::GetAnimNotifies`, `MaxLoopCount` clamped to 2 to
 *  1 000: Engine/Source/Runtime/Engine/Private/Animation/AnimSequenceBase.cpp:398-404); a move
 *  past them here — a hitch, a speed of 1e30 — walks its first `MOST_LAPS − 1` and, in place of
 *  the last of Unreal's, the one its clock lands in, so its windows stand where its clock does; the
 *  laps between are told nothing and their root motion is not taken. A stretch of the log, the
 *  engine's own record of the updates made while the rich update was on its way, walks
 *  `MOST_LAPS` laps for each update it joined (`mixerLog.ts`'s `joins`): every lap of updates of a
 *  frame each, one update's hitch bounded as it is played live. */
const MOST_LAPS = 1000

/** Each lap of a repeat or a ping-pong clip `action` plays that its time passes from
 *  `handed[SINCE]` to `handed[UNTIL]` — the laps the clock stands in (`lapOf`), `MOST_LAPS` at
 *  most for each of the `joined` updates the stretch holds —, walked as a stretch (`stretch`) and
 *  told as it ends where `mode` listens to its laps. A clock that is no number, infinite, or past
 *  2⁵³ laps walks none: it stands in no lap it counts. */
function walkLaps(
  action: Action,
  mode: number,
  tells: boolean,
  take: RootTake | null,
  joined: number,
) {
  // A repeat's lap left through its seam is passed to its end: an event on the seam's side of the
  // lap left is told then, one on the other side as the next lap opens. A ping-pong's turn is the
  // start of the lap after it, which it walks backward.
  const from = handed[SINCE],
    to = handed[UNTIL],
    d = action.clip.duration,
    pingpong = (mode & PINGPONG) !== 0,
    back = to < from,
    step = back ? -1 : 1,
    first = lapOf(action, SINCE, back),
    last = lapOf(action, UNTIL, back)
  // A clock that is no number, infinite, or past the laps a double counts one by one walks none.
  if (!(Math.max(Math.abs(first), Math.abs(last)) <= Number.MAX_SAFE_INTEGER)) return
  // Where a stretch past its laps (`MOST_LAPS` an update) leaps to the lap it lands in; nowhere
  // for one within.
  const most = MOST_LAPS * joined,
    leap = Math.abs(last - first) >= most ? first + step * (most - 1) : NaN
  // Backwards a lap holds its end and not its start: a clock that lands on a seam ends the lap it
  // left there, as one forwards ends the lap it left on reaching its end, so a move tells the same
  // laps and events in one step as in several.
  for (let lap = first; back ? lap >= last : lap <= last; lap += step) {
    if (lap === leap) lap = last
    const a = lap === first ? from - lap * d : back ? d : 0,
      b = lap === last ? to - lap * d : back ? 0 : d,
      turned = pingpong && lap % 2 !== 0
    handed[START] = turned ? d - a : a
    handed[STOP] = turned ? d - b : b
    stretch(action, !pingpong && lap !== last, mode, tells, take)
    if (lap !== last && mode & LAPS) tell(action, LAP)
  }
}

/**
 * One stretch of the clip, from clip time `handed[START]` to `handed[STOP]` either way: its events
 * told where the move `tells` them (`tellEvents`) — forward each instant at `a ≤ t < b`, backward
 * each at `b < t ≤ a`, an instant where the clock starts told and one where it arrives left to the
 * next move, as Unreal triggers a notify just after its frame; `closed` tells one at `b` too (a
 * once action's end, a repeat's seam); each window it overlaps opened — and the root motion of
 * `take` taken.
 */
function stretch(
  action: Action,
  closed: boolean,
  mode: number,
  tells: boolean,
  take: RootTake | null,
) {
  const a = handed[START],
    b = handed[STOP]
  if (a === b && !closed) return
  if (tells) tellEvents(action, closed, mode)
  if (!take) return
  handed[START] = a
  handed[STOP] = b
  takeStretch(take, action)
}
