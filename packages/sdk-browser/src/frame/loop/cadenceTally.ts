// The loop's cadence told as counts: each display tick the main view's loop reads, what left each
// one out (`interactiveFrame.ts`), the submits a frame held for their slot (`slot.ts`), and the
// device's work-done answer timed from each main image's submit (`../render/encoder.ts`). Running
// totals in one typed array, which a frame's row files with the pace as it stood (`fileCadence`,
// `../render/cpuSteps.ts`) and a reader of the frame's time reads as differences over its window
// (`../../diagnostic/time/window.ts`): a tick adds to them, nothing made; a clock is read only
// while a reader is open.
import { ranksOf } from '../../../../math/src/sequence/ranks.ts'
import { CADENCE_WORDS, FRAME_WORD } from '../../diagnostic/time/record.ts'
import { joinAnswer, timeRead } from '../../diagnostic/time/filing.ts'
import { cpuNow } from '../../diagnostic/time/stopwatch.ts'
import { delayOf } from '../framePaceLaw.ts'
import { WORK } from '../framePaceWindow.ts'
import type { FramePace } from '../framePace.ts'
import type { WebgpuPagesCore } from '../backend/runtime.ts'

/** Each running total's place in the tally, by its word (`CADENCE_WORDS`). */
export const CADENCE = ranksOf(CADENCE_WORDS)

/** The loop's running totals, none counted yet (`CADENCE`): never reset, a window reads its own
 *  frames' share as a difference. */
export const createCadenceTally = () => new Float64Array(CADENCE_WORDS.length)

/** The main view's tally and its pace, as its scale control holds them. */
type Paced = { readonly tally: Float64Array; readonly pace: FramePace }

/** Files into `rows`, its frame's row from `at`, the loop's totals and its pace as they stand
 *  (`FRAME_WORD`): a few stores. */
export function fileCadence(rows: Float64Array, at: number, { tally, pace }: Paced) {
  const { reading, frames } = pace
  rows.set(tally, at + FRAME_WORD.ticks)
  rows[at + FRAME_WORD.paceSpacing] = pace.spacing
  rows[at + FRAME_WORD.paceDelay] = delayOf(pace)
  rows[at + FRAME_WORD.paceLateShare] = frames.count ? frames.sums[WORK] / frames.count : Number.NaN
  rows[at + FRAME_WORD.paceGpuMean] = reading.gpuMean
  rows[at + FRAME_WORD.paceGpu] = reading.gpu
  rows[at + FRAME_WORD.paceCpuMean] = reading.cpuMean
  rows[at + FRAME_WORD.paceCpu] = reading.cpu
  rows[at + FRAME_WORD.paceWork] = reading.work
  rows[at + FRAME_WORD.paceUntimed] = reading.untimed
  rows[at + FRAME_WORD.paceBetween] = reading.between ?? Number.NaN
  rows[at + FRAME_WORD.paceSlots] = (pace.slotted ? 1 : 0) + (pace.alone ? 2 : 0)
}

/** The main images whose submit keeps its own stamp while their answers are awaited: past the two
 *  the loop admits, a held one and explicit renders. */
const ANSWERS = 8

/** When each of the last `ANSWERS` main images was submitted, ms on the CPU clock, the `next`-th
 *  the next one's place (`askAnswer`). */
export const createAnswers = () => ({ at: new Float64Array(ANSWERS), next: 0 })

/** A main image submitted now: its place among the stamps, its submit's time kept there, while a
 *  reader of the frame's time is open; -1 otherwise, no clock read. */
export function askAnswer(rt: WebgpuPagesCore) {
  if (!timeRead(rt.context.time)) return -1
  const { answers } = rt.timing,
    slot = answers.next
  answers.next = (slot + 1) % ANSWERS
  answers.at[slot] = cpuNow()
  return slot
}

/** The device answered done the main image stamped at `slot` (`askAnswer`), of round `round`: the
 *  time since its submit joined to its frame's row (`joinAnswer`). */
export function answered(rt: WebgpuPagesCore, slot: number, round: number) {
  const { time } = rt.context
  if (time) joinAnswer(time, rt.timing.timeSession, round, cpuNow() - rt.timing.answers.at[slot])
}
