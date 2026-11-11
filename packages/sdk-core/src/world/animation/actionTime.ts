// An action's clock moved by its mixer or by a graph, and what it passes on the way: the clip's
// events (`Action.onEvent`, Unreal's notifies), its laps (`Action.onLoop`), its end
// (`Action.onFinished`), and the stretches of the clip its root motion is read over
// (`rootMotion.ts`). Only an action that listens or takes root motion walks its stretches: the
// others move their time alone, as the mixer always did. What the listeners are told is held until
// the update that passed it ends (`told`), then told in order (`dispatch`), as Unreal dispatches
// its notifies once its update ended.
import type { Action } from './mixer.ts'
import {
  END,
  EVENTS,
  LAP,
  LAPS,
  PINGPONG,
  REPEAT,
  ROOT,
  endsAt,
  finish,
  modeOf,
  told,
  walksClip,
} from './mixerLog.ts'
import { takeStretch } from './rootMotion.ts'
import { rootTakeOf, type RootTake } from './rootTake.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'

/**
 * Moves `action` to `to` seconds of its own time and walks what it passed: each stretch of the
 * clip between two of its turning points — a lap's end, a ping-pong's turn, a once action's end —
 * as Unreal's `UAnimSequenceBase::GetAnimNotifies` splits a move at the loop. A `'once'` action
 * whose time moves onto its end stops there (`ends`), its fade and blend out ended with it, told by
 * `onFinished`; one that stands still at its end keeps playing, a held last pose. A driver that
 * ends its actions itself passes `ends` false (`animation.graph`).
 */
export function moveAction(action: Action, to: number, ends = true) {
  const from = action.time
  if (to === from) return
  action.time = to
  // Read only of an action that walks: one that does not moves its time alone, as it always did.
  if (walksClip(action)) walkStretch(action, from, to, modeOf(action))
  if (!ends || !endsAt(action, from, to)) return
  finish(action)
  if (action.onFinished) told.push(action, END)
}

/** Walks what `action`'s clock passed from its time `from` to `to`, its events and root motion,
 *  without moving it, as `mode` says it stood (`modeOf`), its root motion of `bone`: a clock's move
 *  (`moveAction`), or one an update made while the rich update was on its way logged for it
 *  (`Mixer._log`). Only an action that listens or takes root motion walks. */
export function walkStretch(
  action: Action,
  from: number,
  to: number,
  mode: number,
  bone = action.mixer.rootBone,
) {
  const take = mode & ROOT ? rootTakeOf(action, bone, true) : null
  if (take || mode & (EVENTS | LAPS)) walkClip(action, from, to, mode, take)
}

/** Walks the stretches of `action`'s clip from its time `from` to `to`, by the loop of `mode`. */
function walkClip(action: Action, from: number, to: number, mode: number, take: RootTake | null) {
  const d = action.clip.duration
  if (!(d > 0)) return
  if (!(mode & (REPEAT | PINGPONG))) {
    const a = clamp(from, 0, d),
      b = clamp(to, 0, d)
    // The end is passed when a move reaches it: an event at the end is told then.
    if (a !== b) stretch(action, a, b, to > from && to >= d, mode, take)
    return
  }
  // A repeat's lap left through its seam is passed to its end: an event on the seam's side of the
  // lap left is told then, one on the other side as the next lap opens. A ping-pong's turn is the
  // start of the lap after it.
  const pingpong = (mode & PINGPONG) !== 0
  if (to > from) {
    const first = Math.floor(from / d),
      last = Math.floor(to / d)
    for (let lap = first; lap <= last; lap++) {
      const a = lap === first ? from - lap * d : 0,
        b = lap === last ? to - lap * d : d
      if (pingpong && lap % 2 !== 0) stretch(action, d - a, d - b, false, mode, take)
      else stretch(action, a, b, !pingpong && lap < last, mode, take)
      if (lap < last && mode & LAPS) told.push(action, LAP)
    }
    return
  }
  // Backwards a lap holds its end and not its start: a clock that lands on a seam ends the lap it
  // left there, as one forwards ends the lap it left on reaching its end, so a move tells the same
  // laps and events in one step as in several.
  const first = ceilDiv(from, d) - 1,
    last = ceilDiv(to, d) - 1
  for (let lap = first; lap >= last; lap--) {
    const a = lap === first ? from - lap * d : d,
      b = lap === last ? to - lap * d : 0
    if (pingpong && lap % 2 !== 0) stretch(action, d - a, d - b, false, mode, take)
    else stretch(action, a, b, !pingpong && lap > last, mode, take)
    if (lap > last && mode & LAPS) told.push(action, LAP)
  }
}

/**
 * One stretch of the clip, from clip time `a` to `b` either way: its events told when `mode`
 * listens to them — forward each at `a ≤ t < b`, backward each at `b < t ≤ a`, an event where the
 * clock starts told and one where it arrives left to the next move, as Unreal triggers a notify
 * just after its frame; `closed` tells one at `b` too (a once action's end, a repeat's seam) — and
 * the root motion of `take` taken.
 */
function stretch(
  action: Action,
  a: number,
  b: number,
  closed: boolean,
  mode: number,
  take: RootTake | null,
) {
  if (a === b && !closed) return
  const events = action.clip.events
  if (mode & EVENTS && events) {
    if (b >= a) {
      for (let i = 0; i < events.length; i++) {
        const t = events[i].time
        if ((t >= a && t < b) || (closed && t === b)) told.push(action, events[i].name)
      }
    } else
      for (let i = events.length - 1; i >= 0; i--) {
        const t = events[i].time
        if ((t > b && t <= a) || (closed && t === b)) told.push(action, events[i].name)
      }
  }
  if (take) takeStretch(take, action, a, b)
}

/** Tells what `told` holds from `from` on, in order — each to its action's listener as it stands
 *  now —, then drops it: the end of an update of the rich kind, and of each update it walks late,
 *  as Unreal's `UAnimInstance::DispatchQueuedAnimEvents`. A listener's own update tells its own. */
export function dispatch(from: number) {
  try {
    for (let i = from; i < told.length; i += 2) {
      const action = told[i] as Action,
        what = told[i + 1]
      if (what === LAP) action.onLoop?.(action)
      else if (what === END) action.onFinished?.(action)
      else action.onEvent?.(what as string, action)
    }
  } finally {
    told.length = from
  }
}
