// What became of the main images the frame pace puts on the canvas at their slot (`slot.ts`), a
// refresh or more after the frame that drew them (#1618, I4): such an image is said `drawnOwed` at
// its frame — drawn, not on the canvas —, shown at its present, which the frame of that refresh
// tells (`FrameMetrics.owedShown`) and the why record's row of it says (`amendImage`), or
// `notDrawn` (`owedDropped`) when it never goes on: its held submit dropped, or a newer image put
// on before it.
import type { WebgpuRunState } from '../backend/state/run.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { NO_IMAGE } from '../../gpu/core/canvasRecord.ts'
import { amendImage } from '../../diagnostic/why/image.ts'
import { NOT_DRAWN, VERDICT } from '../../diagnostic/why/names.ts'

/** A main image drawn for its slot, not on the canvas yet: its number in its world (`NO_IMAGE`:
 *  none waits), the row its why record filed (-1 none) and the verdict it is shown with. */
type ForSlot = { image: number; filed: number; verdict: number }

/** The run's images drawn for their slot (`WebgpuRunState.slotImages`): the one due at the next
 *  slot (`presentDue`), the one owed while a frame drawn after it went on (`OwedImage`), and the
 *  last one put on since the loop's last tick that drew (`shown`, `NO_IMAGE` none). One record a
 *  run, made at its first image drawn so, its fields written in place. */
export type SlotImages = { due: ForSlot; owed: ForSlot; shown: number }

/** None waiting. */
const none = (): ForSlot => ({ image: NO_IMAGE, filed: -1, verdict: -1 })

/** `at` written in place: nothing made on a paced frame. */
function setSlot(at: ForSlot, image: number, filed: number, verdict: number) {
  at.image = image
  at.filed = filed
  at.verdict = verdict
}

/** `at` waits for none. */
const clearSlot = (at: ForSlot) => setSlot(at, NO_IMAGE, -1, -1)

/** Which of the record's images a step names. */
type Which = 'due' | 'owed'

/** The image drawn now, of the main view, waits for its slot (`waitsForSlot`): said `drawnOwed`
 *  at its frame, its row `filed`, shown later with `verdict`. One still due unshown is dropped — a
 *  newer image goes on in its place, never after it. */
export function drawnForSlot(rt: WebgpuPagesRuntime, verdict: number, filed: number) {
  const slots = (rt.run.slotImages ??= { due: none(), owed: none(), shown: NO_IMAGE })
  dropForSlot(rt.run, 'due')
  setSlot(slots.due, rt.timing.mainImage, filed, verdict)
}

/** The image due at the slot is owed past it, a frame drawn after it going on (`presentAtSlot`). */
export function owedForSlot(run: WebgpuRunState) {
  const slots = run.slotImages
  if (!slots) return
  const { due } = slots
  setSlot(slots.owed, due.image, due.filed, due.verdict)
  clearSlot(due)
}

/** The image `which` names went on the canvas: its row says it drawn with its verdict, and the
 *  frame of this refresh tells it (`owedShown`). */
export function shownAtSlot(run: WebgpuRunState, which: Which) {
  const slots = run.slotImages,
    at = slots?.[which]
  if (!at || at.image === NO_IMAGE) return
  amendImage(run, at.filed, VERDICT.drawnOwed, at.verdict, -1)
  slots.shown = at.image
  clearSlot(at)
}

/** The image `which` names never goes on the canvas: its row says it not drawn (`owedDropped`). */
export function dropForSlot(run: WebgpuRunState, which: Which) {
  const at = run.slotImages?.[which]
  if (!at || at.image === NO_IMAGE) return
  amendImage(run, at.filed, VERDICT.drawnOwed, VERDICT.notDrawn, NOT_DRAWN.owedDropped)
  clearSlot(at)
}

/** A tick the loop draws at begins: the images its frame tells shown are the ones put on from now. */
export function slotTickDraws(run: WebgpuRunState) {
  if (run.slotImages) run.slotImages.shown = NO_IMAGE
}

/** The number of the image drawn for its slot that the frame's refresh put on the canvas, `null`
 *  none (`FrameMetrics.owedShown`). */
export function owedShownOf(run: WebgpuRunState) {
  const shown = run.slotImages?.shown ?? NO_IMAGE
  return shown === NO_IMAGE ? null : shown
}
