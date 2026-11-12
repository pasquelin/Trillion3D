// When the listeners of a rich update's actions are told (`Action.onEvent`, `onEventEnd`,
// `onLoop`, `onFinished`, and a graph's `onEnter`): what they are told is held in `told`
// (`mixerLog.ts`, `tell`, `tellEntered`) while an update or a dispatch is under way (`hold`), as
// Unreal queues its notifies, then told once that update ended (`dispatch`) — its events, laps
// and windows' closes in the order it passed them, then the states a graph entered, then its
// ends — as `UAnimInstance::DispatchQueuedAnimEvents` triggers its notifies, then its montages'
// ends. A close made outside them — a page's stop or seek, a graph disposed — is told
// before that call returns (`flush`), once the action stands where it put it, a seek's pose
// written; a stop of every action and a scrub hold theirs while they walk the mixer's actions, and
// tell them once the walk ended (`Mixer.stopAll`, `evaluate`): a listener changes no list under it.
import type { Action } from './mixer.ts'
import type { ClipEvent } from './clip.ts'
import { END, ENTER, LAP, told, type Entering } from './mixerLog.ts'

/** Whether an update or a dispatch is under way: what is held then is told as it ends. */
let holding = false

/** Holds what is told from now on until the update or the dispatch under way ends (`on`), or no
 *  more; the hold it replaces, to give back once that ends. */
export function hold(on: boolean) {
  const was = holding
  holding = on
  return was
}

/** Tells now what was held from `from` on, unless an update or a dispatch under way tells it as it
 *  ends: a close made outside them. */
export function flush(from: number) {
  if (!holding) dispatch(from)
}

/** The slots `told` keeps however few its frames hold: room for 4 096 calls. */
const KEPT = 3 * 4096

/** How much of the most slots the frames held (`told.held`) the next frame still counts: eased by
 *  a thousandth a frame (`easeTold`), not a dispatch — a world's frame makes one for each mixer it
 *  updates —, so that the room each frame needs is kept from frame to frame, and a burst's — a
 *  move of many laps — is given back some thousand frames after it. */
const EASE = 0.999

/** Drops what `told` holds from `from` on, untold, its slots kept emptied: the end of a dispatch,
 *  and of an update a throw ended (`writeRich`), whose calls go with it as a dispatch's past the
 *  listener that threw do. The most slots this frame held (`told.held`) counts what it drops. */
export function drop(from: number) {
  told.calls.fill(null, from, told.count)
  told.held = Math.max(told.held, told.count)
  told.count = from
}

/** Ends a frame of the listeners' calls: a world's walk of its mixers (`advanceMixers`) — a frame
 *  with no mixer playing too —, or a page's own update outside one (`Mixer.update`). Once nothing
 *  is held, the room past four times the most the frames held lately (`told.held`) is given back
 *  down to twice that, `KEPT` at least: a frame that holds as much as the last makes nothing. That
 *  most then counts a thousandth less (`EASE`). */
export function easeTold() {
  const { calls } = told
  if (told.count === 0 && calls.length > KEPT && calls.length > 4 * told.held)
    calls.length = Math.max(KEPT, 2 * Math.ceil(told.held))
  told.held *= EASE
}

/**
 * Tells what `told` holds from `from` on — each to its action's listener as it stands now, a
 * close to the one it had when that changed —, then drops it: the end of an update of the rich
 * kind, and of each update it walks late. As Unreal's `UAnimInstance::DispatchQueuedAnimEvents`
 * triggers its notifies (`TriggerAnimNotifies`), then its montages' ends
 * (`TriggerQueuedMontageEvents`), the events, laps and closes go first in the order they were
 * passed, then the states a graph entered (`onEnter`), then the ends (`onFinished`), a fade out's
 * and a `'once'` action's, in theirs: a listener of a state entered that lets its graph go or
 * stops the actions hears the update whole first. What a listener holds meanwhile — a stop's or a
 * seek's closes, a forced state — is told after them, in a round of its own; a listener's own
 * update tells its own. Makes nothing.
 */
export function dispatch(from: number) {
  const was = hold(true),
    { calls } = told
  try {
    for (let start = from, end = told.count; start < end; start = end, end = told.count)
      for (let pass = 0; pass < 3; pass++)
        for (let i = start; i < end; i += 3) {
          const what = calls[i + 1]
          if ((what === END ? 2 : what === ENTER ? 1 : 0) !== pass) continue
          if (what === ENTER) {
            const entering = calls[i] as Entering
            entering._entered(calls[i + 2] as number)
            continue
          }
          const action = calls[i] as Action
          if (what === END) action.onFinished?.(action)
          else if (what === LAP) action.onLoop?.(action)
          else if (typeof what === 'string') action.onEvent?.(what, action)
          else {
            const heard = (calls[i + 2] as Action['onEventEnd']) ?? action.onEventEnd
            heard?.((what as ClipEvent).name, action)
          }
        }
  } finally {
    drop(from)
    hold(was)
  }
}
