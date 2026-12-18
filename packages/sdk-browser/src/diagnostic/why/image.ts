import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { lowestBit, setBit } from '../../../../math/src/scalar/bits.ts'
import { targetsRetryInMs } from '../../frame/loop/targetsRetry.ts'
import { heldCompileLabel } from '../../lighting/deferred/compileLedger.ts'
import { fileRow, rowAt } from '../rowRing.ts'
import {
  DEVICE_ANSWER,
  DRAWN_BECAUSE,
  EVERY_IMAGE_TERMS,
  FRAME_VERDICTS,
  VERDICT,
} from './names.ts'
import {
  CAUSE_COUNTS,
  CAUSE_WORDS,
  noteHeldCompile,
  REASON_COUNTS,
  ROLE_COUNTS,
  TERM_COUNTS,
  VERDICT_COUNTS,
  WHY_WORD,
  type WhyRecord,
} from './record.ts'

/** Counts each bit set in `bits` at its index past `from`. */
function countBits(counts: Uint32Array, from: number, bits: number) {
  for (let left = bits; left; left &= left - 1) counts[from + lowestBit(left)]++
}

/** The causes of the drawn view's image, one bit each into the ring at `at` and counted at `from`:
 *  its own since its kept image (`FrameHold.causes`) and the world's stamped since its last image
 *  recorded (`FrameHold.seenAt`), which this image has now seen: each names the first image of
 *  each view after it, once. */
function noteCauses(
  why: WhyRecord,
  ring: Int32Array,
  at: number,
  hold: { readonly causes: Uint32Array; seenAt: number },
  from: number,
) {
  const { stamps, counts } = why
  ring.set(hold.causes, at)
  for (let cause = 0; cause < stamps.length; cause++)
    if (stamps[cause] > hold.seenAt) setBit(ring, cause, at)
  hold.seenAt = why.bumps
  for (let word = 0; word < CAUSE_WORDS; word++)
    countBits(counts, from + word * 32, ring[at + word])
}

/** One image of the drawn view into the open record: its words in the ring, the answer it was
 *  held on (-1 none) and, held on targets refused, the wait before they are asked again, why it was
 *  not drawn (`NOT_DRAWN`, -1 none), and its counts under its view's role. Integers only, nothing
 *  made; closed, one test. Where its words start in the ring, -1 closed. */
function noteImage(
  rt: WebgpuPagesRuntime,
  verdict: number,
  because: number,
  unsettled: number,
  answer: number,
  notDrawn = -1,
) {
  const { run } = rt,
    { why } = run.gate
  if (!why?.ring.starts.length) return -1
  const view = rt.views.active,
    at = fileRow(why.ring),
    ring = why.ring.rows!,
    counts = why.counts,
    from = view.role * ROLE_COUNTS
  ring[at + WHY_WORD.frame] = run.frame
  ring[at + WHY_WORD.viewImage] = run.viewImages
  // The world's stamp (`ImageClock`): the main image of the frame, which the views drawn beside it
  // share; a capture, the last one's.
  ring[at + WHY_WORD.image] = rt.timing.mainImage
  ring[at + WHY_WORD.atMs] = rt.timing.mainAtMs
  ring[at + WHY_WORD.view] = view.index
  ring[at + WHY_WORD.role] = view.role
  ring[at + WHY_WORD.verdict] = verdict
  ring[at + WHY_WORD.because] = because
  ring[at + WHY_WORD.unsettled] = unsettled
  ring[at + WHY_WORD.answer] = answer
  ring[at + WHY_WORD.retry] =
    answer === DEVICE_ANSWER['targets refused'] ? targetsRetryInMs(rt) : -1
  ring[at + WHY_WORD.notDrawn] = notDrawn
  // An image drawn for its slot is counted once settled, shown or dropped (`settleImage`): a window
  // that read its row reads the verdict its count says.
  if (verdict !== VERDICT.drawnOwed) counts[from + VERDICT_COUNTS.at + verdict]++
  countBits(counts, from + REASON_COUNTS.at, unsettled)
  // A term that drew the image is its reason: the terms open `DRAWN_BECAUSE`. An image not drawn
  // was drawn by none; one drawn for its slot is counted once it went on (`settleImage`).
  if (verdict !== VERDICT.notDrawn && verdict !== VERDICT.drawnOwed)
    countTerm(counts, from, because)
  noteCauses(why, ring, at + WHY_WORD.causes, run.gate.hold, from + CAUSE_COUNTS.at)
  return at
}

/**
 * A drawn image of the drawn view, once it was submitted (`imageDrawn`, `../../frame/loop/hold.ts`):
 * its verdict (`VERDICT`) and the reason the hold drew it by (`BECAUSE`, a term's index when a term
 * drew it), published on every image as two constant names (`run.frameVerdict`,
 * `run.drawnBecause`), and, while a reader is open, its unsettled work kept in the world's record
 * with its causes (`noteCauses`). Drawn, it was held on no answer: a capture draws while the device
 * still answers (`run.heldOn` says what it would have held on).
 */
export function recordDrawn(
  rt: WebgpuPagesRuntime,
  verdict: number,
  because: number,
  unsettled = 0,
) {
  rt.run.frameVerdict = FRAME_VERDICTS[verdict]
  rt.run.drawnBecause = DRAWN_BECAUSE[because]
  return filedAt(rt, noteImage(rt, verdict, because, unsettled, -1))
}

/** The index the record filed the image noted at `at` under (`RowRing.filed`), -1 closed. */
const filedAt = (rt: WebgpuPagesRuntime, at: number) =>
  at < 0 ? -1 : rt.run.gate.why!.ring.filed - 1

/** `because` counted at the role's counts from `from` where a term drew the image: the terms
 *  open `DRAWN_BECAUSE`. */
function countTerm(counts: Uint32Array, from: number, because: number) {
  if (because >= 0 && because < EVERY_IMAGE_TERMS.length) counts[from + TERM_COUNTS.at + because]++
}

/** An owed image (`settleImage`'s `drawn`) counted into `counts` as settled `to`. */
function countSettled(counts: Uint32Array, drawn: { role: number; because: number }, to: number) {
  const from = drawn.role * ROLE_COUNTS
  counts[from + VERDICT_COUNTS.at + to]++
  if (to !== VERDICT.notDrawn) countTerm(counts, from, drawn.because)
}

/** An image drawn for its slot (`drawnOwed`, `filed`-th in the record, its view's `role` and the
 *  reason it was drawn by), settled `to` — shown at its present with the verdict it was asked
 *  with, or dropped before it (`notDrawn`, why `notDrawn`) —: counted now under its view's role,
 *  its frame having counted no verdict nor term (`noteImage`), the term only where it went on, even
 *  once its row is written over; its row rewritten while the ring still holds it. Nothing for an
 *  image noted while no reader was open, or with none open now; a reader opened since, whose
 *  windows never held it, moves its own counts alike (`WhyReader.seen`): it never counts it. */
export function settleImage(
  run: Pick<WebgpuPagesRuntime['run'], 'gate'>,
  drawn: { filed: number; role: number; because: number },
  to: number,
  notDrawn: number,
) {
  const why = run.gate.why
  // Noted under no reader (`filed` -1), or none open now: none counts it.
  if (drawn.filed < 0 || !why?.ring.starts.length) return
  countSettled(why.counts, drawn, to)
  // A reader opened since holds no row of it: its own counts move alike, it never counts it.
  for (const reader of why.readers)
    if (drawn.filed < reader.openedAt) countSettled(reader.seen, drawn, to)
  const { ring } = why,
    rows = ring.rows
  if (!rows || ring.filed - drawn.filed > ring.capacity) return
  const at = rowAt(ring, drawn.filed)
  if (rows[at + WHY_WORD.verdict] !== VERDICT.drawnOwed) return
  rows[at + WHY_WORD.verdict] = to
  rows[at + WHY_WORD.notDrawn] = notDrawn
}

/** An image of the drawn view the hold asked and that was not drawn (`VERDICT.notDrawn`): published
 *  so, never as drawn, drawn for nothing (`null`, as a held image), and kept in the record while a
 *  reader is open with the reason the hold asked it by and why it was not drawn (`NOT_DRAWN`); the
 *  view keeps the image before, and the next frame asks again (`notDrawn`,
 *  `../../frame/loop/unsettled.ts`). */
export function recordNotDrawn(
  rt: WebgpuPagesRuntime,
  because: number,
  unsettled: number,
  reason: number,
) {
  const { run } = rt
  run.frameVerdict = 'notDrawn'
  run.drawnBecause = null
  noteImage(rt, VERDICT.notDrawn, because, unsettled, -1, reason)
}

/** A held image of the drawn view: its verdict published, drawn for nothing (`null`), and kept
 *  in the record while a reader is open (`recordDrawn`) with the answer it was held on
 *  (`run.heldOn`) — held on `pipelines`, with the label of the compile it waited for
 *  (`heldCompileLabel`, a string the ledger holds): what asked it held, by name. */
export function recordHeld(rt: WebgpuPagesRuntime, verdict: number) {
  const { run } = rt
  run.frameVerdict = FRAME_VERDICTS[verdict]
  run.drawnBecause = null
  const at = noteImage(rt, verdict, -1, 0, run.heldOn)
  if (at >= 0 && run.heldOn === DEVICE_ANSWER.pipelines)
    noteHeldCompile(run.gate.why!, at, heldCompileLabel(rt.gpu.device))
}

/**
 * The main view's temporal convergence as its hold compares it (`taaConverging`), before its
 * clock and its history move: the images since its view changed against the `forgetting` its
 * history waits for, its history's `images` against the `needed` it fills with. Asked only while
 * a reader is open (`why`); the image's first comparison is kept, never a trace's after it.
 */
export function noteProgress(
  rt: WebgpuPagesRuntime,
  why: WhyRecord,
  sinceChange: number,
  forgetting: number,
  images: number,
  needed: number,
) {
  if (rt.views.active !== rt.views.main || why.progressAt === why.ring.filed) return
  const { progress } = why
  progress.sinceChange = sinceChange
  progress.forgetting = forgetting
  progress.images = images
  progress.needed = needed
  why.progressAt = why.ring.filed
}
