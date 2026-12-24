// A HELD CADENCE TRIED FASTER AGAIN (`dynamicResolutionCadenceRetrySeconds`): the cost model's split
// into a fixed part and a part per pixel is learnt from frames of two scales (`dynamicResolution.ts`
// `learnCost`); a load held at one scale shows its total alone, so a fixed part that shrank under
// the same total is never seen, and the faster cadence it refused is never tried.
import { aimOf, type ScaleAim } from './scaleAim.ts'
import { forgetLoad, type DynamicResolution } from './dynamicResolution.ts'
import type { TailWindow } from './scaleTail.ts'
import { forgetFixed } from './scaleTailCost.ts'

/** The most times the first wait a failed try's doubling takes the next one to. */
const MOST_WAITS = 8

/** The longest time between two display frames, ms, that counts as held: a longer one is a page
 *  hidden or stopped, which showed no cadence. */
const LONGEST_GAP_MS = 1000

/** What the retry keeps, fields stored in place: the aim held and the cost model's changes as last
 *  read, and since when, ms; the last display frame it read, ms; the waits the next try takes where
 *  the last left the aim no faster; the aim the last try left, 0 for none; the setting its waits
 *  were counted under, seconds. */
export const createScaleRetry = () => ({
  aim: 0,
  changes: 0,
  since: 0,
  last: 0,
  waits: 1,
  tried: 0,
  seconds: 0,
})

/** The tries forgotten: with the controller's history (`forgetHistory`: another display or other
 *  bounds), or as the setting changes. A load that changes begins the wait again alone. */
export function forgetRetry(r: ReturnType<typeof createScaleRetry>) {
  r.aim = r.tried = 0
  r.waits = 1
}

/** Whether the setting retries this scale: timed, choosing its cadence, with no budget named, and the
 *  engine's own only where it aims on its slowest frames. */
const retried = ({ rules, timed, bounds }: RetryWindow) =>
  rules.dynamicResolutionCadenceRetrySeconds > 0 &&
  timed &&
  bounds.auto &&
  !(rules.dynamicResolutionFrameTimeBudgetMs > 0) &&
  (!bounds.guarded || rules.dynamicResolutionFasterCadence)

/** What the retry reads of the controller (`scaleWindow.ts`). */
interface RetryWindow {
  timed: boolean
  bounds: { auto: boolean; guarded?: true }
  rules: {
    dynamicResolutionCadenceRetrySeconds: number
    dynamicResolutionFrameTimeBudgetMs: number
    dynamicResolutionFasterCadence: boolean
  }
  dynamic: DynamicResolution
  aim: ScaleAim
  tail: TailWindow['tail']
  retry: ReturnType<typeof createScaleRetry>
}

/**
 * Judged as a display frame begins, `cap` its frame cap, on a scale the setting retries (`retried`): where
 * the aim (`aimOf`) and the cost model stood a whole wait — the setting's, doubled by each try that
 * left the aim no faster — and the model or a failed step refuses the next faster cadence, its split
 * is forgotten (`forgetLoad`), as on a load that changed: the aim's own step then tries that
 * cadence, and learns the split anew. The wait is of frames shown one after the other: a scale not
 * retried, or a page that showed none for a while (`LONGEST_GAP_MS`), begins it again; the setting
 * switched or changed also forgets the doubled waits. Fields read of objects: a
 * call passes no number boxed.
 */
export function retryCadence(w: RetryWindow, cap: { floor: number; drawnAt: number }) {
  const { retry: r, aim } = w,
    seconds = w.rules.dynamicResolutionCadenceRetrySeconds
  if (seconds !== r.seconds) {
    forgetRetry(r)
    r.seconds = seconds
  }
  if (!retried(w)) {
    r.aim = 0
    return
  }
  const wait = seconds * 1000,
    { cost } = w.dynamic,
    { floor, drawnAt: now } = cap,
    held = aimOf(aim, floor),
    away = now - r.last > LONGEST_GAP_MS
  r.last = now
  if (away || aim.before || held !== r.aim || cost.changes !== r.changes) {
    r.aim = held
    r.changes = cost.changes
    r.since = now
    return
  }
  // A guard on its slowest frames holds the fixed part the model forgot (`scaleTail.ts`).
  const refused = cost.fixedMs > 0 || (w.tail ? w.tail.known : aim.failed === cost.changes)
  if (held <= Math.max(floor, 1) || !refused) return
  // Where the last try left a faster aim, one wait held is enough: the waits start again.
  const waits = held < r.tried ? 1 : r.waits
  if (now - r.since < wait * waits) return
  r.waits = Math.min(2 * waits, MOST_WAITS)
  r.tried = held
  forgetLoad(w.dynamic)
  if (w.tail) forgetFixed(w.tail)
}
