// An action's clock moved by its mixer or by a graph, and what it passes on the way: the clip's
// events (`Action.onEvent`, Unreal's notifies), its laps (`Action.onLoop`), its end
// (`Action.onFinished`), and the stretches of the clip its root motion is read over
// (`rootMotion.ts`). Only an action that listens or takes root motion walks its stretches: the
// others move their time alone, as the mixer always did.
import type { Action } from './mixer.ts'
import { endsAt, finish, walksClip } from './mixerLog.ts'
import { takeStretch } from './rootMotion.ts'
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
  walkStretch(action, from, to)
  if (!ends || !endsAt(action, from, to)) return
  finish(action)
  action.onFinished?.(action)
}

/** Walks what `action`'s clock passed from its time `from` to `to`, its events and root motion,
 *  without moving it: a clock's move (`moveAction`), or one an update made while the rich update
 *  was on its way logged for it (`Mixer._log`). Only an action that listens or takes root motion
 *  walks. */
export function walkStretch(action: Action, from: number, to: number) {
  if (walksClip(action)) walkClip(action, from, to)
}

/** Walks the stretches of `action`'s clip from its time `from` to `to`, by its loop mode. */
function walkClip(action: Action, from: number, to: number) {
  const d = action.clip.duration
  if (!(d > 0)) return
  if (action.loop === 'once') {
    const a = clamp(from, 0, d),
      b = clamp(to, 0, d)
    // The end is passed when a move reaches it: an event at the end is told then.
    if (a !== b) stretch(action, a, b, endsAt(action, from, to))
    return
  }
  // A repeat's lap left through its seam is passed to its end: an event on the seam's side of the
  // lap left is told then, one on the other side as the next lap opens. A ping-pong's turn is the
  // start of the lap after it.
  const pingpong = action.loop === 'pingpong'
  if (to > from) {
    const first = Math.floor(from / d),
      last = Math.floor(to / d)
    for (let lap = first; lap <= last; lap++) {
      const a = lap === first ? from - lap * d : 0,
        b = lap === last ? to - lap * d : d
      if (pingpong && lap % 2 !== 0) stretch(action, d - a, d - b, false)
      else stretch(action, a, b, !pingpong && lap < last)
      if (lap < last) action.onLoop?.(action)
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
    if (pingpong && lap % 2 !== 0) stretch(action, d - a, d - b, false)
    else stretch(action, a, b, !pingpong && lap > last)
    if (lap > last) action.onLoop?.(action)
  }
}

/**
 * One stretch of the clip, from clip time `a` to `b` either way: its events told — forward each
 * at `a ≤ t < b`, backward each at `b < t ≤ a`, an event where the clock starts told and one where
 * it arrives left to the next move, as Unreal triggers a notify just after its frame; `closed`
 * tells one at `b` too (a once action's end, a repeat's seam) — and its root motion taken.
 */
function stretch(action: Action, a: number, b: number, closed: boolean) {
  if (a === b && !closed) return
  const events = action.clip.events,
    tell = action.onEvent
  if (tell && events) {
    if (b >= a) {
      for (let i = 0; i < events.length; i++) {
        const t = events[i].time
        if ((t >= a && t < b) || (closed && t === b)) tell(events[i].name, action)
      }
    } else
      for (let i = events.length - 1; i >= 0; i--) {
        const t = events[i].time
        if ((t > b && t <= a) || (closed && t === b)) tell(events[i].name, action)
      }
  }
  if (action.rootMotion) takeStretch(action, a, b)
}
