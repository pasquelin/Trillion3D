import {
  HELD_FRAME_VERDICTS,
  SHOWN_FRAME_VERDICTS,
  type FrameMetrics,
} from '../../contracts/metrics.ts'
import { finiteOrNull } from '../../diagnostic/frameTime.ts'

/**
 * The stats panel's header rate is one image's, never a mean: the last image a person was shown,
 * 1000 over its real interval from the image shown before it. Each frame files its interval here
 * (`fileShown`): the one the engine's time instrument files in its row (`rafIntervalMs`, the row's
 * `intervalMs`), summed over the images drawn since the last one shown, a withheld one included.
 * Every other figure of the panel is the instrument's window (`TimeWindow`).
 *
 * Cost: `fileShown` runs on every frame of the world read, in the frame hook: two set lookups and
 * three field writes, nothing made — O(1), no allocation.
 */
export interface ShownInterval {
  /** The last image shown's interval from the image shown before it, ms; `null` unmeasured or
   *  before one. */
  ms: number | null
  /** The drawn images' intervals summed since the last image shown, ms; NaN once one was
   *  unmeasured. The first image filed counts its own interval alone: the images drawn before it
   *  are not known. The panel's collector starts its `ms` at the interval of the last image shown
   *  the module filed before it (`StatsFiled.lastShownMs`), its own alone likewise. */
  sinceMs: number
}

/** Whether the frame of `metrics` showed an image: an image drawn for its slot went on the canvas
 *  at its refresh (`owedShown`), whatever became of its own; or not held, its verdict a shown one,
 *  or none from an engine that does not hold its frames. */
export const showsImage = ({ frameHeld, frameVerdict, owedShown }: FrameMetrics) =>
  owedShown != null || (!frameHeld && (!frameVerdict || SHOWN_FRAME_VERDICTS.has(frameVerdict)))

/** The verdict of the images the frame of `metrics` put on the canvas: the final image of a view's
 *  establishment among them first (`noiseFinal`), the one a page waits for, whichever went on after
 *  it; else its own where it was shown with it, else one drawn for its slot that went on since the
 *  frame before (`owedShownVerdict`); `null` for none. @internal Read by shownImage.test.ts. */
export function shownVerdictOf({
  frameVerdict,
  owedShownVerdict,
}: Pick<FrameMetrics, 'frameVerdict' | 'owedShownVerdict'>) {
  if (owedShownVerdict === 'noiseFinal') return owedShownVerdict
  return frameVerdict && SHOWN_FRAME_VERDICTS.has(frameVerdict)
    ? frameVerdict
    : (owedShownVerdict ?? null)
}

/** A world's shown interval, before any frame. */
export const shownInterval = (): ShownInterval => ({ ms: null, sinceMs: 0 })

/**
 * Files a frame's `metrics` into `into`: a frame held (`frameHeld`, a held verdict) drew no image
 * and files nothing, unless an image drawn for its slot went on at its refresh (`owedShown`); an
 * image drawn adds its interval to the sum since the last shown; one shown (a shown verdict, an
 * image drawn for its slot put on the canvas at the frame's refresh — counted at its present, not
 * at its drawing —, or none from an engine that does not hold its frames) takes that sum as its
 * interval. Returns whether an image was shown. O(1), nothing made: it runs every frame.
 */
export function fileShown(into: ShownInterval, metrics: FrameMetrics) {
  const verdict = metrics.frameVerdict,
    held = metrics.frameHeld || (!!verdict && HELD_FRAME_VERDICTS.has(verdict))
  // A held frame's refresh counts where an image drawn for its slot went on at it.
  if (held && metrics.owedShown == null) return false
  into.sinceMs += finiteOrNull(metrics.rafIntervalMs) ?? Number.NaN
  if (!showsImage(metrics)) return false
  // Every image that went on since the frame before shares its time — those drawn for their slot,
  // and the frame's own where it went on with it —: the last one's interval, one of them.
  const own = !held && !!verdict && SHOWN_FRAME_VERDICTS.has(verdict) ? 1 : 0
  into.ms = finiteOrNull(into.sinceMs / Math.max(1, (metrics.owedShownCount ?? 0) + own))
  into.sinceMs = 0
  return true
}
