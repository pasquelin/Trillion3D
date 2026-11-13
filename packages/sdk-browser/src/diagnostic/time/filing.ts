import { fileRow, rowAt } from '../rowRing.ts'
import { gcd } from '../../../../math/src/scalar/integers.ts'
import { gpuPassStageOf, passOwnMs, passTotals } from './stage/mapping.ts'
import { WEBGPU_STAGES } from './stage/passDeclaration.ts'
import { cpuNow, msSince } from './stopwatch.ts'
import { isAsked } from './gpu/cadence.ts'
import { VIEW_ROLES } from '../why/names.ts'
import type { GpuTimingSample } from './gpu/types.ts'
import {
  FRAME_WORD,
  NAMES,
  OUTSIDE_AT,
  OUTSIDE_VIEW,
  PASS_WORD,
  SAMPLE_WORD,
  STAGES_AT,
  UNCLASSIFIED_AT,
  type TimeRecord,
} from './record.ts'

// What files into the world's record of the frame's time (`record.ts`) and the tests it files by:
// whether a reader is open, the rows given back, the GPU samples' rows, their passes' and the
// times joined into their frame's row. The renderer that times the samples
// (`../../frame/prepare/timing.ts`) and the readers (`window.ts`) call it: their code, never the
// core's, which holds the record alone.

/** The view of a GPU sample of a view drawn beside the main one (`SAMPLE_WORD.view`), by its role
 *  (`WebgpuView.role`) and its index among the views of that role: one per view, never 0 (the main
 *  image) nor `OUTSIDE_VIEW`, whatever its index. */
export const besideView = (role: number, index: number) => (index + 1) * VIEW_ROLES.length + role

/** Whether a reader of `time` is open: what a frame's `FILE_ROWS` is decided by. */
export const timeRead = (time: TimeRecord | undefined): time is TimeRecord =>
  !!time?.frames.starts.length

/** Whether a reader of `time`'s frame time is open (`readers`): the GPU samples are filed only
 *  then. */
export const samplesRead = (time: TimeRecord | undefined): time is TimeRecord =>
  !!time && isAsked(time.readers)

/** The rows of `time` given back once nothing files into them any more — no window open, and no
 *  session filing its bound rows for a profile, whose passive windows read them
 *  (`SessionTimers.profiled`) —, the samples and their passes once no reader of the frame's time is
 *  open: made again by the next. */
export function releaseRows(time: TimeRecord) {
  if (!time.frames.starts.length && !profiling(time)) time.frames.rows = null
  if (!isAsked(time.readers)) time.samples.rows = time.passes.rows = null
}

/** Whether a session alive files its bound rows into `time` for a profile. */
function profiling(time: TimeRecord) {
  for (const session of time.timers.values()) if (session.profiled()) return true
  return false
}

/** The stage column of a pass of an image (`STAGE_COLUMNS`). */
const imageStage = (name: string) => {
  const stage = gpuPassStageOf(name)
  return stage ? WEBGPU_STAGES.indexOf(stage) : UNCLASSIFIED_AT
}
const outsideStage = () => OUTSIDE_AT

/** The id of the label `name`, named at its first sample, its stage found then; past `NAMES`
 *  labels, 0: the other passes' (`record.ts`). */
function nameId(time: TimeRecord, name: string) {
  let id = time.ids.get(name)
  if (id !== undefined) return id
  if (time.names.length === NAMES) return 0
  id = time.names.push(name) - 1
  time.ids.set(name, id)
  time.stages[id] = imageStage(name)
  return id
}

/** Files each pass of `sample` into the pass ring, by its label's id. */
function filePasses(time: TimeRecord, sample: GpuTimingSample) {
  const { seen } = time,
    rows = time.passes
  sample.passes.forEach((pass, k) => {
    if (seen.names[k] !== pass.name) {
      seen.names[k] = pass.name
      seen.ids[k] = nameId(time, pass.name)
    }
    const at = fileRow(rows)
    rows.rows![at + PASS_WORD.name] = seen.ids[k]
    rows.rows![at + PASS_WORD.ownMs] = passOwnMs(pass) ?? Number.NaN
  })
}

/** The index of the frame row of session `session` and round `round`, -1 when gone from the ring
 *  or never filed: frames are in order, a few rows back. */
function frameRowOf(time: TimeRecord, session: number, round: number) {
  const ring = time.frames,
    rows = ring.rows
  for (let k = ring.filed - 1; rows && k >= Math.max(0, ring.filed - ring.capacity); k--) {
    const at = rowAt(ring, k)
    if (rows[at + FRAME_WORD.session] !== session) continue
    const found = rows[at + FRAME_WORD.round]
    if (found === round) return k
    if (found < round) return -1
  }
  return -1
}

/** Where the frame row of session `session` and round `round` starts in the record's rows, while a
 *  reader is open and the ring still holds it; -1 otherwise. */
function joinedRow(time: TimeRecord, session: number, round: number) {
  const k = timeRead(time) ? frameRowOf(time, session, round) : -1
  return k < 0 ? -1 : rowAt(time.frames, k)
}

/** The main image of round `round` of session `session` had the device's idle before it read
 *  `idleMs` at most, `spans` of the work outside the images taken off it (`Timeline`): its frame's
 *  row takes both, while a reader is open. */
export function joinIdle(
  time: TimeRecord,
  session: number,
  round: number,
  idleMs: number,
  spans: number,
) {
  const at = joinedRow(time, session, round)
  if (at < 0) return
  time.frames.rows![at + FRAME_WORD.idleMs] = idleMs
  time.frames.rows![at + FRAME_WORD.idleSpans] = spans
}

/** The device answered the main image of round `round` of session `session` done `ms` after its
 *  submit (`../../frame/loop/cadenceTally.ts`): its frame's row takes it, while a reader is open. An
 *  answer that lands once its frame was read is no read's. */
export function joinAnswer(time: TimeRecord, session: number, round: number, ms: number) {
  const at = joinedRow(time, session, round)
  if (at >= 0) time.frames.rows![at + FRAME_WORD.answerMs] = ms
}

/**
 * Files a GPU sample of session `session`, of view `view` (0 the main one, `OUTSIDE_VIEW` the work
 * outside the images, `besideView` a view drawn beside the main one) under the frame row of its
 * round (`sample.round`), its stages summed by the profile's rule (`passTotals`) and its passes;
 * the main image's time and idle, and the outside work's, are joined into that row. A sample whose
 * row the record holds no more, or never held (a round under way as the reader opened), is no
 * read's: it is not filed. Called only while a reader is open, once the sample came back.
 */
export function fileGpuSample(
  time: TimeRecord,
  session: number,
  view: number,
  sample: GpuTimingSample,
) {
  const row = frameRowOf(time, session, sample.round ?? Number.NaN)
  if (row < 0) return
  const started = cpuNow()
  const outside = view === OUTSIDE_VIEW,
    at = fileRow(time.samples),
    rows = time.samples.rows!,
    ms = sample.submittedMs ?? Number.NaN
  rows[at + SAMPLE_WORD.row] = row
  rows[at + SAMPLE_WORD.view] = view
  rows[at + SAMPLE_WORD.submittedMs] = ms
  rows[at + SAMPLE_WORD.submissions] = sample.submissions?.length || 1
  rows[at + SAMPLE_WORD.passFirst] = time.passes.filed
  rows[at + SAMPLE_WORD.passCount] = sample.passes.length
  rows.fill(Number.NaN, at + STAGES_AT, at + time.samples.width)
  const totals = passTotals(sample.passes, outside ? outsideStage : imageStage)
  for (const [column, total] of totals) rows[at + STAGES_AT + column] = total ?? Number.NaN
  // A round that submitted nothing: its stage its time, 0 (`NaN` failed).
  if (outside && !sample.passes.length) rows[at + STAGES_AT + OUTSIDE_AT] = ms
  filePasses(time, sample)
  if (sample.gridNs) time.quantumNs = gcd(time.quantumNs, sample.gridNs)
  const frame = time.frames.rows!,
    joined = rowAt(time.frames, row)
  if (outside) frame[joined + FRAME_WORD.outsideMs] = ms
  else if (view === 0) {
    frame[joined + FRAME_WORD.gpuMs] = ms
    frame[joined + FRAME_WORD.idleMs] = sample.idleBetweenMs ?? Number.NaN
    frame[joined + FRAME_WORD.idleSpans] = sample.idleSpans ?? 0
    frame[joined + FRAME_WORD.untimedMs] = sample.untimedMs ?? Number.NaN
  }
  time.selfMs += msSince(started)
  time.selfSteps++
}
