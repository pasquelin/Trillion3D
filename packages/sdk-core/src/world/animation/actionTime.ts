// An action's clock moved by its mixer or by a graph, and what it passes on the way: the clip's
// events (`Action.onEvent`, `Action.onEventEnd`, Unreal's notifies and notify states,
// `actionEvents.ts`), its laps (`Action.onLoop`), its end (`Action.onFinished`), and the stretches
// of the clip its root motion is read over (`rootMotion.ts`). Only an action that walks its clip
// (`walksClip`: one that listens, takes root motion or holds a window open, which its move closes)
// walks its stretches: the others move their time alone, as the mixer always did. What the
// listeners are told is held until the update that passed it ends (`tell`, `actionTell.ts`),
// then told — its events, laps and closes, then its ends — as Unreal dispatches its notifies, then
// its montages' ends, once its update ended.
import type { Action } from './mixer.ts'
import {
  END,
  LAP,
  LAPS,
  PINGPONG,
  REPEAT,
  endsAt,
  fadedWeight,
  finish,
  modeOf,
  tell,
  walksClip,
} from './mixerLog.ts'
import { takeStretch } from './rootMotion.ts'
import { rootTakeOf, type RootTake } from './rootTake.ts'
import { endWindows, lapOf, leaveWindows, tellEvents, tellsEvents } from './actionEvents.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'

/**
 * Moves `action` to `to` seconds of its own time and walks what it passed: each stretch of the
 * clip between two of its turning points — a lap's end, a ping-pong's turn, a once action's end —
 * as Unreal's `UAnimSequenceBase::GetAnimNotifies` splits a move at the loop. A `'once'` action
 * whose time moves onto its end stops there (`ends`), its fade and blend out ended with it, told by
 * `onFinished`; one that stands still at its end keeps playing, a held last pose. A driver that
 * ends its actions itself passes `ends` false (`animation.graph`); the mixer's update passes the
 * root take it samples (`take`), found once. A clock standing still keeps open only the windows
 * its action still tells (`tellsEvents`): a weight fallen to nothing or its listeners gone close
 * them, as a move would.
 */
export function moveAction(action: Action, to: number, ends = true, take = rootTakeOf(action)) {
  const from = action.time
  if (to === from) {
    if (action._opened && !tellsEvents(action, modeOf(action), fadedWeight(action)))
      endWindows(action)
    return
  }
  action.time = to
  // Read only of an action that walks: one that does not moves its time alone, as it always did.
  if (walksClip(action)) walkStretch(action, from, to, modeOf(action), take, fadedWeight(action))
  if (!ends || !endsAt(action, from, to)) return
  finish(action)
  if (action.onFinished) tell(action, END)
}

/**
 * Walks the stretches of `action`'s clip from its time `from` to `to` without moving its clock, by
 * the loop and the listeners `mode` says it had (`modeOf`) and the `weight` it counted (its weight
 * by its fade), the root motion of `take` taken: a clock's move (`moveAction`), or one an update
 * made while the rich update was on its way logged for it (`Mixer._log`), walked once its clock
 * stands elsewhere. Then closes the windows of its clip open that do not hold the clock where the
 * stretch leaves it (`leaveWindows`, at `to`): all of them, told where a listener hears, for a move
 * that tells nothing (`tellsEvents`) — Unreal's diff of a frame's notify states.
 */
export function walkStretch(
  action: Action,
  from: number,
  to: number,
  mode: number,
  take: RootTake | null,
  weight: number,
) {
  const d = action.clip.duration
  if (!(d > 0)) return
  const tells = tellsEvents(action, mode, weight)
  if (mode & (REPEAT | PINGPONG)) {
    if (tells || take || mode & LAPS) walkLaps(action, from, to, mode, tells, take)
  } else if (tells || take) {
    const a = clamp(from, 0, d),
      b = clamp(to, 0, d)
    // The end is passed when a move reaches it: an event at the end is told then.
    if (a !== b) stretch(action, a, b, to > from && to >= d, mode, tells, take)
  }
  if (!action._opened) return
  if (tells) leaveWindows(action, to, to < from, mode)
  else endWindows(action)
}

/** Each lap of a repeat or a ping-pong clip `action` plays that its time passes from `from` to `to`
 *  — the laps the clock stands in (`lapOf`) —, walked as a stretch (`stretch`) and told as it ends
 *  where `mode` listens to its laps. */
function walkLaps(
  action: Action,
  from: number,
  to: number,
  mode: number,
  tells: boolean,
  take: RootTake | null,
) {
  // A repeat's lap left through its seam is passed to its end: an event on the seam's side of the
  // lap left is told then, one on the other side as the next lap opens. A ping-pong's turn is the
  // start of the lap after it, which it walks backward.
  const d = action.clip.duration,
    pingpong = (mode & PINGPONG) !== 0,
    back = to < from,
    step = back ? -1 : 1,
    first = lapOf(from, d, back),
    last = lapOf(to, d, back)
  // Backwards a lap holds its end and not its start: a clock that lands on a seam ends the lap it
  // left there, as one forwards ends the lap it left on reaching its end, so a move tells the same
  // laps and events in one step as in several.
  for (let lap = first; back ? lap >= last : lap <= last; lap += step) {
    const a = lap === first ? from - lap * d : back ? d : 0,
      b = lap === last ? to - lap * d : back ? 0 : d
    if (pingpong && lap % 2 !== 0) stretch(action, d - a, d - b, false, mode, tells, take)
    else stretch(action, a, b, !pingpong && lap !== last, mode, tells, take)
    if (lap !== last && mode & LAPS) tell(action, LAP)
  }
}

/**
 * One stretch of the clip, from clip time `a` to `b` either way: its events told where the move
 * `tells` them (`tellEvents`) — forward each instant at `a ≤ t < b`, backward each at `b < t ≤ a`,
 * an instant where the clock starts told and one where it arrives left to the next move, as Unreal
 * triggers a notify just after its frame; `closed` tells one at `b` too (a once action's end, a
 * repeat's seam); each window it overlaps opened — and the root motion of `take` taken.
 */
function stretch(
  action: Action,
  a: number,
  b: number,
  closed: boolean,
  mode: number,
  tells: boolean,
  take: RootTake | null,
) {
  if (a === b && !closed) return
  if (tells) tellEvents(action, a, b, closed, mode)
  if (take) takeStretch(take, action, a, b)
}
