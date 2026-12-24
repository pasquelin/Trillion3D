// A HELD CADENCE TRIED FASTER AGAIN (`dynamicResolutionCadenceRetrySeconds`): the cost model's split
// into a fixed part and a part per pixel is learnt from frames of two scales (`dynamicResolution.ts`
// `learnCost`); a load held at one scale shows its total alone, so a fixed part that shrank under
// the same total is never seen, and the faster cadence it refused is never tried.
import { aimOf, type ScaleAim } from './scaleAim.ts'
import { forgetLoad, type DynamicResolution } from './dynamicResolution.ts'

/** The most times the first wait a failed try's doubling takes the next one to. */
const MOST_WAITS = 8

/** What the retry keeps, fields stored in place: the aim held and the cost model's changes as last
 *  read, and since when, ms; the waits the next try takes; the aim the last try left, 0 for none. */
export const createScaleRetry = () => ({ aim: 0, changes: 0, since: 0, waits: 1, tried: 0 })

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
  retry: ReturnType<typeof createScaleRetry>
}

/**
 * Judged as a display frame begins, `cap` its frame cap, on a timed scale that chooses its cadence — one
 * with no budget named, and the engine's own only where it aims on its slowest frames —: where the aim (`aimOf`) and the
 * cost model stood a whole wait — the setting's, doubled by each try that left the
 * aim no faster — and the model or a failed step refuses the next faster cadence, the model's split
 * is forgotten (`forgetLoad`), as on a load that changed: the aim's own step then tries that
 * cadence, and learns the split anew. The setting at 0 reads nothing more. Fields read of objects: a
 * call passes no number boxed.
 */
export function retryCadence(w: RetryWindow, cap: { floor: number; drawnAt: number }) {
  const { rules } = w,
    seconds = rules.dynamicResolutionCadenceRetrySeconds
  if (!(seconds > 0) || !w.timed || !w.bounds.auto) return
  if (rules.dynamicResolutionFrameTimeBudgetMs > 0) return
  if (w.bounds.guarded && !rules.dynamicResolutionFasterCadence) return
  const { retry: r, aim } = w,
    { cost } = w.dynamic,
    { floor, drawnAt: now } = cap,
    held = aimOf(aim, floor)
  if (aim.before || held !== r.aim || cost.changes !== r.changes) {
    r.aim = held
    r.changes = cost.changes
    r.since = now
    return
  }
  if (held <= Math.max(floor, 1) || !(cost.fixedMs > 0 || aim.failed === cost.changes)) return
  if (now - r.since < seconds * 1000 * r.waits) return
  // The last try left a faster aim, held a whole wait: the next waits start again at one.
  r.waits = held < r.tried ? 1 : Math.min(2 * r.waits, MOST_WAITS)
  r.tried = held
  forgetLoad(w.dynamic)
}
