// What became of the main images the frame pace puts on the canvas at their slot (`slot.ts`), a
// refresh or more after the frame that drew them (#1618, I4): such an image is said `drawnOwed` at
// its frame — drawn, not on the canvas —, shown at its present, which the first frame published
// after it tells (`FrameMetrics.owedShown`, `owedShownVerdict`) and the rows of it in the why
// record (`amendImage`) and the frame's time (`amendFrameVerdict`) take back with the verdict it
// was asked with; or `notDrawn` (`owedDropped`) when it never goes on — its held submit dropped,
// or a newer image put on before it —, the view then drawing again where it was its last image.
import type { WebgpuRunState } from '../backend/state/run.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { NO_IMAGE } from '../../gpu/core/canvasRecord.ts'
import { amendImage } from '../../diagnostic/why/image.ts'
import { NOT_DRAWN, VERDICT } from '../../diagnostic/why/names.ts'
import { amendFrameVerdict } from '../../diagnostic/time/frameRow.ts'

/** A main image drawn for its slot, not on the canvas yet: its number in its world (`NO_IMAGE`:
 *  none waits), the rows the why record and the frame's time filed of it (-1 none) and the verdict
 *  it is shown with. */
type ForSlot = { image: number; filed: number; timed: number; verdict: number }

/** The run's images drawn for their slot (`WebgpuRunState.slotImages`): the one due at the next
 *  slot (`presentDue`), the one owed while a frame drawn after it went on (`OwedImage`), the last
 *  one put on that no frame published yet (`shown`, `NO_IMAGE` none) and its verdict, and the
 *  newest main image drawn (`newest`). One record a run, made at its first image drawn so, its
 *  fields written in place. */
export type SlotImages = {
  due: ForSlot
  owed: ForSlot
  shown: number
  shownVerdict: number
  newest: number
}

/** What a step of the slot reads: the run, and the world's record of the frame's time. */
type SlotRun = { run: WebgpuRunState; context: Pick<WebgpuPagesRuntime['context'], 'time'> }

/** None waiting. */
const none = (): ForSlot => ({ image: NO_IMAGE, filed: -1, timed: -1, verdict: -1 })

/** `at` written in place: nothing made on a paced frame. */
function setSlot(at: ForSlot, image: number, filed: number, timed: number, verdict: number) {
  at.image = image
  at.filed = filed
  at.timed = timed
  at.verdict = verdict
}

/** `at` waits for none. */
const clearSlot = (at: ForSlot) => setSlot(at, NO_IMAGE, -1, -1, -1)

/** Which of the record's images a step names. */
type Which = 'due' | 'owed'

/** The image drawn now, of the main view, waits for its slot (`waitsForSlot`): said `drawnOwed`
 *  at its frame, its why row `filed`, shown later with `verdict`. One still due unshown is dropped
 *  — a newer image goes on in its place, never after it. */
export function drawnForSlot(rt: WebgpuPagesRuntime, verdict: number, filed: number) {
  const slots = (rt.run.slotImages ??= {
    due: none(),
    owed: none(),
    shown: NO_IMAGE,
    shownVerdict: -1,
    newest: NO_IMAGE,
  })
  drawnWithFrame(rt)
  dropForSlot(rt, 'due')
  setSlot(slots.due, rt.timing.mainImage, filed, -1, verdict)
}

/** A main image is drawn now (`waitsForSlot`): the newest, whatever waits for its slot. */
export function drawnWithFrame(rt: SlotRun & Pick<WebgpuPagesRuntime, 'timing'>) {
  const slots = rt.run.slotImages
  if (slots) slots.newest = rt.timing.mainImage
}

/** The frame's time filed its row `timed` of the image due (`fileFrameTimeOf`): amended with it. */
export function timedForSlot(run: WebgpuRunState, image: number, timed: number) {
  const due = run.slotImages?.due
  if (due && due.image === image) due.timed = timed
}

/** The image due at the slot is owed past it, a frame drawn after it going on (`presentAtSlot`). */
export function owedForSlot(run: WebgpuRunState) {
  const slots = run.slotImages
  if (!slots) return
  const { due } = slots
  setSlot(slots.owed, due.image, due.filed, due.timed, due.verdict)
  clearSlot(due)
}

/** The image `which` names went on the canvas: its rows say it drawn with its verdict, and the next
 *  frame published tells it (`owedShown`, `takeOwedShown`). */
export function shownAtSlot(rt: SlotRun, which: Which) {
  const slots = rt.run.slotImages,
    at = slots?.[which]
  if (!at || at.image === NO_IMAGE) return
  amendImage(rt.run, at.filed, VERDICT.drawnOwed, at.verdict, -1)
  amendFrameVerdict(rt.context.time, at.timed, VERDICT.drawnOwed, at.verdict)
  slots.shown = at.image
  slots.shownVerdict = at.verdict
  clearSlot(at)
}

/** The image `which` names never goes on the canvas: its rows say it not drawn (`owedDropped`).
 *  Where it was the view's newest image, the view shows none it asked: its next frame draws again
 *  (`notDrawn`, `unsettled.ts`). */
export function dropForSlot(rt: SlotRun, which: Which) {
  const slots = rt.run.slotImages,
    at = slots?.[which]
  if (!at || at.image === NO_IMAGE) return
  amendImage(rt.run, at.filed, VERDICT.drawnOwed, VERDICT.notDrawn, NOT_DRAWN.owedDropped)
  amendFrameVerdict(rt.context.time, at.timed, VERDICT.drawnOwed, VERDICT.notDrawn)
  if (at.image === slots.newest) rt.run.frameVerdict = 'notDrawn'
  clearSlot(at)
}

/** The image drawn for its slot that went on the canvas since the last frame published, and the
 *  verdict it went on with (`FrameMetrics.owedShown`, `owedShownVerdict`), `null` none: read once,
 *  by the frame's metrics, so that one put on at a refresh no frame published is told by the next. */
export function takeOwedShown(run: WebgpuRunState) {
  const slots = run.slotImages
  if (!slots || slots.shown === NO_IMAGE) return null
  taken.image = slots.shown
  taken.verdict = slots.shownVerdict
  slots.shown = NO_IMAGE
  slots.shownVerdict = -1
  return taken
}

/** What `takeOwedShown` hands back, read at once: one record, written in place. */
const taken = { image: NO_IMAGE, verdict: -1 }
