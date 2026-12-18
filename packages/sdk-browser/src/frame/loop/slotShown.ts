// What became of the main images the frame pace puts on the canvas at their slot (`slot.ts`), a
// refresh or more after the frame that drew them (#1618, I4): such an image is said `drawnOwed` at
// its frame — drawn, not on the canvas —, shown at its present, which the first frame published
// after it tells (`FrameMetrics.owedShown`, `owedShownVerdict`, `owedShownCount`) and the rows of
// it in the why record (`settleImage`) and the frame's time (`amendFrameVerdict`) take back with the
// verdict it was asked with; or `notDrawn` (`owedDropped`) when it never goes on — its held submit
// dropped, or a newer image put on before it —, the view then drawing again where it was its last
// image.
import type { WebgpuRunState } from '../backend/state/run.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { NO_IMAGE } from '../../gpu/core/canvasRecord.ts'
import { settleImage } from '../../diagnostic/why/image.ts'
import { NOT_DRAWN, VERDICT, VIEW_ROLE } from '../../diagnostic/why/names.ts'
import { amendFrameVerdict } from '../../diagnostic/time/frameRow.ts'

/** A main image drawn for its slot, not on the canvas yet: its number in its world (`NO_IMAGE`:
 *  none waits), the rows the why record and the frame's time filed of it (-1 none), its view's
 *  role and the reason it was drawn by (`settleImage`), and the verdict it is shown with. */
type ForSlot = {
  image: number
  filed: number
  timed: number
  role: number
  because: number
  verdict: number
}

/** The images drawn for their slot put on the canvas since the frame before told them: the newest
 *  (`NO_IMAGE` none), the verdict they tell — the newest's, unless one of them ended a view's
 *  establishment (`noiseFinal`), which no later one overwrites —, and how many. */
type Shown = { image: number; verdict: number; count: number }

/** The run's images drawn for their slot (`WebgpuRunState.slotImages`): the one due at the next
 *  slot (`presentDue`), the one owed while a frame drawn after it went on (`OwedImage`), those put
 *  on that no frame told yet (`putOn`), those the frame published now tells (`told`,
 *  `tellOwedShown`), and the number of the last main image drawn (`drawn`, `mainDrawn`). One record
 *  a run, made at its first image drawn so, its fields written in place. */
export type SlotImages = { due: ForSlot; owed: ForSlot; putOn: Shown; told: Shown; drawn: number }

/** What a step of the slot reads: the run, the main image's number, the world's record of the
 *  frame's time. */
type SlotRun = {
  run: WebgpuRunState
  timing: Pick<WebgpuPagesRuntime['timing'], 'mainImage'>
  context: Pick<WebgpuPagesRuntime['context'], 'time'>
}

/** None waiting. */
const none = (): ForSlot => ({
  image: NO_IMAGE,
  filed: -1,
  timed: -1,
  role: VIEW_ROLE.main,
  because: -1,
  verdict: -1,
})

/** None put on. */
const noneShown = (): Shown => ({ image: NO_IMAGE, verdict: -1, count: 0 })

/** `at` written as `from` is, in place: nothing made on a paced frame. */
function setSlot(at: ForSlot, from: ForSlot) {
  at.image = from.image
  at.filed = from.filed
  at.timed = from.timed
  at.role = from.role
  at.because = from.because
  at.verdict = from.verdict
}

/** What waits for none. */
const NONE = none()

/** `at` waits for none. */
const clearSlot = (at: ForSlot) => setSlot(at, NONE)

/** Which of the record's images a step names. */
type Which = 'due' | 'owed'

/** The image drawn now, of the main view, waits for its slot (`waitsForSlot`): said `drawnOwed`
 *  at its frame, its why row `filed`, the reason it was drawn by `because`, shown later with
 *  `verdict`. One still due unshown is dropped — a newer image goes on in its place, never after
 *  it. */
export function drawnForSlot(
  rt: WebgpuPagesRuntime,
  verdict: number,
  because: number,
  filed: number,
) {
  const slots = (rt.run.slotImages ??= {
    due: none(),
    owed: none(),
    putOn: noneShown(),
    told: noneShown(),
    drawn: NO_IMAGE,
  })
  slots.drawn = rt.timing.mainImage
  dropForSlot(rt, 'due')
  const { due } = slots
  due.image = rt.timing.mainImage
  due.filed = filed
  due.timed = -1
  due.role = rt.views.main.role
  due.because = because
  due.verdict = verdict
}

/** A main image drawn now, numbered `image` in its world (`imageDrawn`): the view's newest, which a
 *  drop of an image drawn for its slot compares with (`dropForSlot`). One in no count (`NO_IMAGE`,
 *  `composedImageNumber`: an explicit render after the loop's image) is no newer image. */
export function mainDrawn(run: WebgpuRunState, image: number) {
  if (run.slotImages && image !== NO_IMAGE) run.slotImages.drawn = image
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
  setSlot(slots.owed, slots.due)
  clearSlot(slots.due)
}

/** The number of the image due at its slot, `NO_IMAGE` none. */
export const dueImage = (run: WebgpuRunState) => run.slotImages?.due.image ?? NO_IMAGE

/** The image `which` names went on the canvas: its rows say it drawn with its verdict, and the next
 *  frame published tells it (`tellOwedShown`). */
export function shownAtSlot(rt: SlotRun, which: Which) {
  const slots = rt.run.slotImages,
    at = slots?.[which]
  if (!at || at.image === NO_IMAGE) return
  settleImage(rt.run, at, at.verdict, -1)
  amendFrameVerdict(rt.context.time, at.timed, VERDICT.drawnOwed, at.verdict)
  const { putOn } = slots
  putOn.image = at.image
  if (putOn.verdict !== VERDICT.noiseFinal) putOn.verdict = at.verdict
  putOn.count++
  clearSlot(at)
}

/** The image `which` names never goes on the canvas: its rows say it not drawn (`owedDropped`).
 *  Where it was the view's newest image — the last main image drawn (`mainDrawn`), whatever frames
 *  held since —, the view shows none it asked: its next frame draws again (`notDrawn`,
 *  `unsettled.ts`). */
export function dropForSlot(rt: SlotRun, which: Which) {
  const at = rt.run.slotImages?.[which]
  if (!at || at.image === NO_IMAGE) return
  settleImage(rt.run, at, VERDICT.notDrawn, NOT_DRAWN.owedDropped)
  amendFrameVerdict(rt.context.time, at.timed, VERDICT.drawnOwed, VERDICT.notDrawn)
  if (at.image === rt.run.slotImages!.drawn) rt.run.frameVerdict = 'notDrawn'
  clearSlot(at)
}

/** At the end of the main image's frame (`renderWebgpuPages`): the images drawn for their slot put
 *  on since the frame before told are the ones this frame tells (`told`, `owedShownOf`), once, read
 *  by every reader of its metrics alike; one put on at a refresh no frame was drawn at is told by the
 *  next frame. */
export function tellOwedShown(run: WebgpuRunState) {
  const slots = run.slotImages
  if (!slots) return
  const { putOn, told } = slots
  told.image = putOn.image
  told.verdict = putOn.verdict
  told.count = putOn.count
  putOn.image = NO_IMAGE
  putOn.verdict = -1
  putOn.count = 0
}

/** What the frame published now tells of the images drawn for their slot put on since the one
 *  before (`FrameMetrics.owedShown`, `owedShownVerdict`, `owedShownCount`): none, `null`. Read
 *  without moving anything. */
export function owedShownOf(run: WebgpuRunState) {
  const told = run.slotImages?.told
  return told && told.image !== NO_IMAGE ? told : null
}
