import { createRowRing, fileRow, float64Rows, rowAt, type RowRing } from '../rowRing.ts'
import { gcd } from '../../../../math/src/scalar/integers.ts'
import { ranksOf } from '../../../../math/src/sequence/ranks.ts'
import { CPU_STEP_NAMES } from './stage/cpuStepTable.ts'
import { gpuPassStageOf, passOwnMs, passTotals } from './stage/mapping.ts'
import { WEBGPU_STAGES } from './stage/passDeclaration.ts'
import { createCadence, type Cadence } from './gpu/cadence.ts'
import { NEVER } from './gpu/timingState.ts'
import { cpuNow, msSince } from './stopwatch.ts'
import { VIEW_ROLES } from '../why/names.ts'
import type { GpuTimingSample } from './gpu/types.ts'
import { UNCLASSIFIED } from '../../../../sdk-core/src/diagnostic/frameTime.ts'

/** Frames, GPU samples and their passes the record keeps, the most recent: a reader that reads
 *  less often loses the oldest ones' details. */
const FRAMES = 512,
  SAMPLES = 512,
  PASSES = 65536
/** Pass labels the record names, the first `NAMES`: the passes past them are read as one. */
export const NAMES = 4096
const OTHER_PASSES = 'other passes'

/** The stages a GPU sample's row sums its passes into, by column: the engine's, then the
 *  unclassified. */
export const STAGE_COLUMNS = [...WEBGPU_STAGES, UNCLASSIFIED] as const
const UNCLASSIFIED_AT = WEBGPU_STAGES.length
/** The column of the stage of the work outside the images (`STAGE_COLUMNS`). */
export const OUTSIDE_AT = WEBGPU_STAGES.indexOf('outside')

/** The view of a GPU sample of the work outside the images (`SAMPLE_WORD.view`). */
export const OUTSIDE_VIEW = -1

/** The view of a GPU sample of a view drawn beside the main one (`SAMPLE_WORD.view`), by its role
 *  (`WebgpuView.role`) and its index among the views of that role: one per view, never 0 (the main
 *  image) nor `OUTSIDE_VIEW`, whatever its index. */
export const besideView = (role: number, index: number) => (index + 1) * VIEW_ROLES.length + role

/**
 * The words of a frame's row: its session (`TimeRecord.sessions`), its main image's number (the
 * GPU sample's `frame`), its round (`WebgpuTimingState.round`: the session's frame counter, which
 * every GPU sample of the frame carries and joins it by), its main view's verdict (`VERDICT`),
 * whether its bound row was filed for a profile (1) or for a reader alone (0: `FILE_ROWS`), the
 * interval from the frame before (`rafIntervalMs`), the display's refresh, its main-thread time
 * (`cpuFrameMs`), the instrument's own main-thread time since the frame before and the clock
 * differences it sums, the image timer's tallies of sampled and dropped images, then what its
 * samples bring when they land: its image's GPU time, its work outside the images' and the
 * device's idle before its image at most, with the spans of the work timed taken off it
 * (`Timeline`). Then its bound row (`CPU_STEP`, from `BOUNDS_AT`), NaN where it filed none. NaN
 * unmeasured, every word.
 */
export const FRAME_WORD = ranksOf([
  'session',
  'frame',
  'round',
  'verdict',
  'profiled',
  'intervalMs',
  'refreshMs',
  'cpuMs',
  'instrumentMs',
  'instrumentSteps',
  'sampledFrames',
  'droppedSamples',
  'gpuMs',
  'outsideMs',
  'idleMs',
  'idleSpans',
])
/** Where a frame's bound row starts in its row. */
export const BOUNDS_AT = FRAME_WORD.idleSpans + 1

/** What a frame files into the record (`WebgpuTimingState.fileRows`), decided once per frame:
 *  nothing (0), its row for a reader, with its bound row for a reader, or with its bound row for a
 *  profile (`FRAME_WORD.profiled`). */
export const FILE_ROWS = { none: 0, row: 1, bounds: 2, profiled: 3 } as const

/** What a session tells the record while it lives (`TimeRecord.timers`), from its timing's
 *  preparation to its dispose: the oldest round whose GPU samples — its main image's, its views'
 *  beside it, its work outside the images' — may still be in flight (`Infinity` for none), a
 *  promise held once every sample in flight has landed, and whether its frames file their bound
 *  rows for a profile (debug mode, the stage profile, a listened channel: `FILE_ROWS.profiled`). */
type SessionTimers = { pending(): number; flush(): Promise<void>; profiled(): boolean }

/** The words of a GPU sample's row: the index of its frame's row in the frame ring (`rowAt`), its
 *  view (0 the main one, `OUTSIDE_VIEW` the work outside the images, `besideView` a view drawn
 *  beside the main one), the time its submissions cover, how many, where its passes start in the
 *  pass ring and how many, then its stages' own shares summed (`STAGE_COLUMNS`, NaN for a stage
 *  it did not run or ran with a pass unmeasured: `passTotals`). */
export const SAMPLE_WORD = ranksOf([
  'row',
  'view',
  'submittedMs',
  'submissions',
  'passFirst',
  'passCount',
])
/** Where a sample's stages start in its row. */
export const STAGES_AT = SAMPLE_WORD.passCount + 1

/** The words of a pass's row: its label's id (`TimeRecord.names`) and its own share (0 for a pass
 *  the driver skipped, NaN for one with no valid pair: `passOwnMs`). */
export const PASS_WORD = ranksOf(['name', 'ownMs'])

/**
 * The world's record of the frame's time, written only while a reader is open
 * (`world.diagnostic.time.open()`, `world.openCpuSteps()`) or the CPU bounds are profiled: with
 * none, the rings hold nothing and the frame path tests one integer (`FILE_ROWS`, decided where the
 * frame's bounds are with `timeRead`). Every session the world opens files into it: each
 * frame's row (`../../frame/render/cpuSteps.ts`), each GPU sample and its passes
 * (`fileGpuSample`), its times joined into its frame's row as it lands. The readers read them back
 * (`window.ts`); `readers` is the cadence the readers of the frame's time ask of the GPU timers.
 */
export type TimeRecord = {
  frames: RowRing<Float64Array>
  samples: RowRing<Float64Array>
  passes: RowRing<Float64Array>
  /** The pass labels by id, each label's id, and each id's stage column (`STAGE_COLUMNS`). */
  names: string[]
  ids: Map<string, number>
  stages: number[]
  /** The label and id of each pass position last seen: a sample's passes come in the same order
   *  image after image, so the label is matched before the map is asked. */
  seen: { names: string[]; ids: number[] }
  /** The sessions that filed into it: each takes the next number, its rows' `session`. */
  sessions: number
  /** Each session alive, by its number: a frame's row is settled, and read, once its session
   *  filed a later row or is gone, and no sample of its round or of a round before it is in
   *  flight (`./window.ts`). */
  timers: Map<number, SessionTimers>
  /** What the readers of the frame's time ask of the timers (`../gpu/cadence.ts`). */
  readers: Cadence
  /** The grid every timestamp read so far lies on, ns; 0 before any. */
  quantumNs: number
  /** The instrument's own main-thread time not filed in a frame's row yet, ms, and the clock
   *  differences it sums: each errs by one clock step. */
  selfMs: number
  selfSteps: number
}

/** A world's record of the frame's time, nothing open: its rows are made at the first reader
 *  (`openRowWindow`) and given back when the last closes (`releaseRows`). */
export const createTimeRecord = (): TimeRecord => ({
  frames: createRowRing(float64Rows, BOUNDS_AT + CPU_STEP_NAMES.length, FRAMES),
  samples: createRowRing(float64Rows, STAGES_AT + STAGE_COLUMNS.length, SAMPLES),
  passes: createRowRing(float64Rows, PASS_WORD.ownMs + 1, PASSES),
  names: [OTHER_PASSES],
  ids: new Map([[OTHER_PASSES, 0]]),
  stages: [UNCLASSIFIED_AT],
  seen: { names: [], ids: [] },
  sessions: 0,
  timers: new Map(),
  readers: createCadence(),
  quantumNs: 0,
  selfMs: 0,
  selfSteps: 0,
})

/** Whether a reader of `time` is open: what a frame's `FILE_ROWS` is decided by. */
export const timeRead = (time: TimeRecord | undefined): time is TimeRecord =>
  !!time?.frames.starts.length

/** Whether a reader of `time`'s frame time is open (`readers`): the GPU samples are filed only
 *  then. */
export const samplesRead = (time: TimeRecord | undefined): time is TimeRecord =>
  !!time && time.readers.every !== NEVER

/** The rows of `time` given back once nothing files into them any more — no window open, and no
 *  session filing its bound rows for a profile, whose passive windows read them
 *  (`SessionTimers.profiled`) —, the samples and their passes once no reader of the frame's time is
 *  open: made again by the next. */
export function releaseRows(time: TimeRecord) {
  if (!time.frames.starts.length && !profiling(time)) time.frames.rows = null
  if (time.readers.every === NEVER) time.samples.rows = time.passes.rows = null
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
 *  labels, `OTHER_PASSES`'s. */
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
  const k = timeRead(time) ? frameRowOf(time, session, round) : -1
  if (k < 0) return
  const at = rowAt(time.frames, k)
  time.frames.rows![at + FRAME_WORD.idleMs] = idleMs
  time.frames.rows![at + FRAME_WORD.idleSpans] = spans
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
  }
  time.selfMs += msSince(started)
  time.selfSteps++
}
