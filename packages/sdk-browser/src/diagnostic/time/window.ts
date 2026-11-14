import { rowAt, type RowRing } from '../rowRing.ts'
import { openRowWindow, rowStillAt, spanFrames, type RowSpan } from '../rowWindow.ts'
import { explainWindow, timeStat } from '../../../../sdk-core/src/diagnostic/frameWindow.ts'
import {
  explainFrame,
  finiteOrNull,
  type GpuStageTime,
  type GpuTimeWindow,
  type TimeHandle,
  type TimeImage,
  type TimeOptions,
  type TimeStat,
  type TimeWindow,
} from '../../../../sdk-core/src/diagnostic/frameTime.ts'
import {
  BOUNDS_AT,
  FRAME_WORD,
  NAMES,
  OUTSIDE_AT,
  OUTSIDE_VIEW,
  PASS_WORD,
  SAMPLE_WORD,
  STAGE_COLUMNS,
  STAGES_AT,
  type TimeRecord,
} from './record.ts'
import { releaseRows } from './filing.ts'
import { CPU_STEP_STAGE } from './stage/cpuStepTable.ts'
import { WEBGPU_STAGES } from './stage/passDeclaration.ts'
import { sumByStage } from './stage/stageDeposits.ts'
import { cpuClockResolutionMs, cpuNow, msSince } from './stopwatch.ts'
import { nanosecondsToMs } from './gpu/types.ts'
import { FRAME_VERDICTS, HELD_VERDICTS, VIEW_ROLES } from '../why/names.ts'
import { viewName } from '../why/naming.ts'
import { appendTo } from '../../../../math/src/sequence/counts.ts'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { refusalOf } from '../../frame/framePaceLaw.ts'

type Rows = RowRing<Float64Array>

/** The labels a record names at most, per side (an image's, the work outside the images'). */
const LABELS = NAMES
/** The bounds each CPU stage sums, by its index: what its time errs by, in clock steps. */
const STAGE_STEPS = WEBGPU_STAGES.map((_, at) => CPU_STEP_STAGE.filter((s) => s === at).length)

/** Where the next row of row `k`'s session starts, whatever other sessions filed between; -1
 *  before it is filed. */
function nextOfSession(ring: Rows, k: number) {
  const rows = ring.rows!,
    session = rows[rowAt(ring, k) + FRAME_WORD.session]
  for (let next = k + 1; next < ring.filed; next++) {
    const at = rowAt(ring, next)
    if (rows[at + FRAME_WORD.session] === session) return at
  }
  return -1
}

/** The time row `k`'s frame stayed on screen: the interval the next row of its session measured
 *  from it; `null` before that row is filed, or the interval unmeasured. */
function intervalAfter(ring: Rows, k: number) {
  const next = nextOfSession(ring, k)
  return next < 0 ? null : finiteOrNull(ring.rows![next + FRAME_WORD.intervalMs])
}

/** Each frame of `span`, its main image explained, and the drawn images' intervals. */
function framesOf(ring: Rows, span: RowSpan) {
  const rows = ring.rows!
  const images: TimeImage[] = [],
    intervals: number[] = []
  for (let k = span.first; k < span.first + span.count; k++) {
    const at = rowAt(ring, k),
      verdict = rows[at + FRAME_WORD.verdict],
      held = HELD_VERDICTS.has(verdict)
    const intervalMs = intervalAfter(ring, k),
      cpuMs = finiteOrNull(rows[at + FRAME_WORD.cpuMs]),
      gpuMs = finiteOrNull(rows[at + FRAME_WORD.gpuMs])
    const refreshMs = finiteOrNull(rows[at + FRAME_WORD.refreshMs])
    if (!held && intervalMs !== null) intervals.push(intervalMs)
    const besideMs = finiteOrNull(rows[at + FRAME_WORD.outsideMs]),
      explained = explainFrame({ intervalMs, refreshMs, cpuMs, gpuMs, besideMs, held })
    images.push({
      frame: rows[at + FRAME_WORD.frame],
      image: rows[at + FRAME_WORD.image],
      atMs: rows[at + FRAME_WORD.atMs],
      verdict: FRAME_VERDICTS[verdict],
      intervalMs,
      cpuMs,
      gpuMs,
      outsideMs: besideMs,
      refreshes: explained.refreshes,
      bound: explained.bound,
      waitMs: explained.waitMs,
      toNextRefreshMs: explained.toNextRefreshMs,
    })
  }
  return { images, intervals }
}

/** A word's finite values over the frames of `span`, the held ones left out with `drawn`. */
function wordOf(ring: Rows, span: RowSpan, word: number, drawn: boolean) {
  const rows = ring.rows!,
    values: number[] = []
  for (let k = span.first; k < span.first + span.count; k++) {
    const at = rowAt(ring, k)
    if (drawn && HELD_VERDICTS.has(rows[at + FRAME_WORD.verdict])) continue
    if (Number.isFinite(rows[at + word])) values.push(rows[at + word])
  }
  return values
}

/** Each CPU stage's bounds summed per drawn frame of `span` (`sumByStage`), and the instrument's
 *  own time per frame under `diagnostic`; each bound the clock's step once per bound summed, the
 *  instrument's once per difference its frames summed at most. */
function cpuOf(ring: Rows, span: RowSpan, clockMs: number) {
  const rows = ring.rows!,
    sums = new Float64Array(WEBGPU_STAGES.length),
    touched = new Uint8Array(WEBGPU_STAGES.length),
    values = new Map<number, number[]>()
  const add = (at: number, ms: number) => {
    if (at < 0 || !Number.isFinite(ms)) return
    sums[at] += ms
    touched[at] = 1
  }
  for (let k = span.first; k < span.first + span.count; k++) {
    const at = rowAt(ring, k)
    if (HELD_VERDICTS.has(rows[at + FRAME_WORD.verdict])) continue
    sums.fill(0)
    touched.fill(0)
    sumByStage(rows, CPU_STEP_STAGE, add, at + BOUNDS_AT)
    touched.forEach((on, stage) => on && appendTo(values, stage, sums[stage]))
  }
  const cpu: Record<string, TimeStat> = {}
  for (const [stage, list] of values)
    cpu[WEBGPU_STAGES[stage]] = timeStat(list, clockMs * STAGE_STEPS[stage])!
  const steps = Math.max(1, maxOf(wordOf(ring, span, FRAME_WORD.instrumentSteps, false)))
  const own = timeStat(wordOf(ring, span, FRAME_WORD.instrumentMs, false), steps * clockMs)
  if (own) cpu.diagnostic = own
  return cpu
}

/** The image timer's tally `word` gained over the frames of `span`: from the frame before it
 *  when still in the ring and of its session, else from its first (whose own gain is then left
 *  out); `null` across two sessions. */
function tallyOf(ring: Rows, span: RowSpan, word: number) {
  if (!span.count) return null
  const rows = ring.rows!,
    before = rowStillAt(ring, span.first - 1),
    last = rowAt(ring, span.first + span.count - 1)
  const session = rows[last + FRAME_WORD.session],
    sameBefore = before >= 0 && rows[before + FRAME_WORD.session] === session,
    first = sameBefore ? before : rowAt(ring, span.first)
  return rows[first + FRAME_WORD.session] === session
    ? rows[last + word] - rows[first + word]
    : null
}

/** What the samples of a window gather, made once per read: each side's labels summed per sample
 *  (`LABELS` image ones, then as many outside), their values and most passes summed in one; the
 *  rounds of the work outside the images given up (a sample with no time). */
function gpuGather() {
  return {
    sums: new Float64Array(2 * LABELS),
    counts: new Uint16Array(2 * LABELS),
    voided: new Uint8Array(2 * LABELS),
    touched: [] as number[],
    labelValues: new Map<number, number[]>(),
    labelPasses: new Uint16Array(2 * LABELS),
    stageValues: new Map<number, number[]>(),
    stagePasses: new Uint16Array(STAGE_COLUMNS.length),
    frame: [] as number[],
    outside: [] as number[],
    views: new Map<number, number[]>(),
    viewSubmissions: new Map<number, number>(),
    submissions: 1,
    outsideSubmissions: 1,
    dropped: 0,
  }
}
type GpuGather = ReturnType<typeof gpuGather>

/** Sample `at`'s passes summed by label into `into`, a label with a pass unmeasured left out of
 *  the sample; a sample whose passes left the ring adds none. */
function gatherPasses(time: TimeRecord, at: number, outside: boolean, into: GpuGather) {
  const rows = time.samples.rows!,
    first = rows[at + SAMPLE_WORD.passFirst],
    count = rows[at + SAMPLE_WORD.passCount]
  if (rowStillAt(time.passes, first) < 0) return
  const side = outside ? LABELS : 0,
    stagePasses = new Uint16Array(STAGE_COLUMNS.length)
  for (let k = first; k < first + count; k++) {
    const p = rowAt(time.passes, k),
      id = time.passes.rows![p + PASS_WORD.name],
      key = side + id,
      ms = time.passes.rows![p + PASS_WORD.ownMs]
    if (!into.counts[key]) into.touched.push(key)
    into.counts[key]++
    stagePasses[outside ? OUTSIDE_AT : time.stages[id]]++
    if (Number.isFinite(ms)) into.sums[key] += ms
    else into.voided[key] = 1
  }
  for (const key of into.touched) {
    if (!into.voided[key]) appendTo(into.labelValues, key, into.sums[key])
    into.labelPasses[key] = Math.max(into.labelPasses[key], into.counts[key])
    into.sums[key] = into.counts[key] = into.voided[key] = 0
  }
  into.touched.length = 0
  stagePasses.forEach((n, c) => (into.stagePasses[c] = Math.max(into.stagePasses[c], n)))
}

/** Sample `at`'s time filed by its view, and its stages' totals (`STAGES_AT`); a view beside the
 *  main one's (`besideView`) its time alone, by view. */
function gatherSample(time: TimeRecord, at: number, into: GpuGather) {
  const rows = time.samples.rows!,
    view = rows[at + SAMPLE_WORD.view],
    ms = rows[at + SAMPLE_WORD.submittedMs],
    submissions = rows[at + SAMPLE_WORD.submissions]
  if (view > 0) {
    if (!Number.isFinite(ms)) return
    appendTo(into.views, view, ms)
    into.viewSubmissions.set(view, Math.max(into.viewSubmissions.get(view) ?? 1, submissions))
    return
  }
  const outside = view === OUTSIDE_VIEW
  if (Number.isFinite(ms)) (outside ? into.outside : into.frame).push(ms)
  else if (outside) into.dropped++
  if (outside) into.outsideSubmissions = Math.max(into.outsideSubmissions, submissions)
  else into.submissions = Math.max(into.submissions, submissions)
  for (let c = 0; c < STAGE_COLUMNS.length; c++)
    if (Number.isFinite(rows[at + STAGES_AT + c]))
      appendTo(into.stageValues, c, rows[at + STAGES_AT + c])
  gatherPasses(time, at, outside, into)
}

/** The stages of `into`, each with its passes, every bound the quantum once per pass summed. */
function stagesOf(time: TimeRecord, into: GpuGather, quantumMs: number) {
  const stages: Record<string, GpuStageTime> = {}
  for (const [c, values] of into.stageValues) {
    const stat = timeStat(values, quantumMs * into.stagePasses[c])
    if (stat) stages[STAGE_COLUMNS[c]] = { ...stat, passes: {} }
  }
  for (const [key, values] of into.labelValues) {
    const id = key % LABELS,
      stage = STAGE_COLUMNS[key >= LABELS ? OUTSIDE_AT : time.stages[id]]
    const stat = timeStat(values, quantumMs * into.labelPasses[key])
    const passes = stages[stage]?.passes as Record<string, TimeStat> | undefined
    if (stat && passes) passes[time.names[id]] = stat
  }
  return stages
}

/** The name of a view beside the main one by its samples' view (`besideView`): `pageView 0`. */
const besideName = (view: number) =>
  viewName(view % VIEW_ROLES.length, Math.floor(view / VIEW_ROLES.length) - 1)

/** The GPU part of a window: the samples joined to its frames' rows gathered (`SAMPLE_WORD.row`),
 *  its frames' idle at most and tallies; the idle ± one quantum, and one more per span of the work
 *  timed it had taken off. */
function gpuOf(time: TimeRecord, frames: RowSpan): GpuTimeWindow {
  const into = gpuGather(),
    quantumMs = nanosecondsToMs(time.quantumNs),
    ring = time.samples,
    end = frames.first + frames.count
  for (let k = Math.max(0, ring.filed - ring.capacity); ring.rows && k < ring.filed; k++) {
    const at = rowAt(ring, k),
      row = ring.rows[at + SAMPLE_WORD.row]
    if (row >= frames.first && row < end) gatherSample(time, at, into)
  }
  const views: Record<string, TimeStat> = {}
  for (const [view, values] of into.views)
    views[besideName(view)] = timeStat(values, quantumMs * into.viewSubmissions.get(view)!)!
  const idleSpans = Math.max(0, maxOf(wordOf(time.frames, frames, FRAME_WORD.idleSpans, true)))
  const dropped = tallyOf(time.frames, frames, FRAME_WORD.droppedSamples)
  return {
    frame: timeStat(into.frame, quantumMs * into.submissions),
    outside: timeStat(into.outside, quantumMs * into.outsideSubmissions),
    idleAtMost: timeStat(
      wordOf(time.frames, frames, FRAME_WORD.idleMs, true),
      quantumMs * (1 + idleSpans),
    ),
    stages: stagesOf(time, into, quantumMs),
    views,
    sampledFrames: tallyOf(time.frames, frames, FRAME_WORD.sampledFrames),
    droppedSamples: dropped === null ? null : dropped + into.dropped,
  }
}

type Cadence = NonNullable<TimeWindow['cadence']>

/** The pace as the last frame of `span` filed it (`FRAME_WORD.pace*`), its spacing's range over
 *  the span, and why it shows no schedule of one refresh fewer on a refresh of `refreshMs`, read by
 *  its own law (`refusalOf`); `null` where no pace was filed. */
function paceOf(ring: Rows, span: RowSpan, refreshMs: number | null): Cadence['pace'] {
  const rows = ring.rows!,
    last = rowAt(ring, span.first + span.count - 1),
    word = (at: number) => rows[last + at]
  const spacing = word(FRAME_WORD.paceSpacing),
    spacings = wordOf(ring, span, FRAME_WORD.paceSpacing, false)
  if (!Number.isFinite(spacing)) return null
  const untimed = word(FRAME_WORD.paceUntimed),
    between = word(FRAME_WORD.paceBetween),
    reading = {
      gpuMean: word(FRAME_WORD.paceGpuMean),
      gpu: word(FRAME_WORD.paceGpu),
      cpuMean: word(FRAME_WORD.paceCpuMean),
      cpu: word(FRAME_WORD.paceCpu),
      work: word(FRAME_WORD.paceWork),
      untimed: finiteOrNull(untimed),
      between: finiteOrNull(between),
    },
    slots = word(FRAME_WORD.paceSlots),
    slotted = (slots & 1) === 1,
    lateShare = finiteOrNull(word(FRAME_WORD.paceLateShare))
  const read = { ...reading, untimed, between, gpuAt: 0, gpuHighAt: 0 }
  return {
    spacing,
    spacingLow: minOf(spacings),
    spacingHigh: maxOf(spacings),
    delay: word(FRAME_WORD.paceDelay),
    lateShare,
    slotted,
    alone: (slots & 2) === 2,
    reading,
    refusal: refreshMs === null ? null : refusalOf(read, refreshMs, slotted, spacing, lateShare),
  }
}

/** Each device answer of the frames of `span` less its image's GPU time, where its image was
 *  sampled and began on an idle device (`TimeWindow.cadence.answerLateMs`). */
function lateAnswers(ring: Rows, span: RowSpan) {
  const rows = ring.rows!,
    late: number[] = []
  for (let k = span.first; k < span.first + span.count; k++) {
    const at = rowAt(ring, k),
      answer = rows[at + FRAME_WORD.answerMs],
      gpu = rows[at + FRAME_WORD.gpuMs]
    if (Number.isFinite(answer) && Number.isFinite(gpu) && rows[at + FRAME_WORD.idleMs] > 0)
      late.push(answer - gpu)
  }
  return late
}

/** What spaced the images of the frames of `span` (`TimeWindow.cadence`): the loop's running
 *  totals gained over them (`tallyOf`), the drawn frames, the device's answers — one clock step
 *  each, the late ones the GPU time's bound `gpuBoundMs` more —, the device's own time before each
 *  image queued behind the one before (`untimedMs`, the GPU time's bound each), and the pace
 *  (`paceOf`); `null` across two sessions or with no total filed. */
function cadenceOf(
  ring: Rows,
  span: RowSpan,
  refreshMs: number | null,
  [clockMs, gpuBoundMs]: readonly [number, number],
): Cadence | null {
  const gained = (word: number) => tallyOf(ring, span, word) ?? Number.NaN
  const ticks = gained(FRAME_WORD.ticks),
    timed = gained(FRAME_WORD.heldSubmitsTimed)
  if (!Number.isFinite(ticks)) return null
  return {
    ticks,
    missed: gained(FRAME_WORD.missedTicks),
    drawn: wordOf(ring, span, FRAME_WORD.verdict, true).length,
    leftOut: {
      drain: gained(FRAME_WORD.drainTicks),
      saturated: gained(FRAME_WORD.saturatedTicks),
      pace: gained(FRAME_WORD.paceTicks),
      cap: gained(FRAME_WORD.capTicks),
      measuring: gained(FRAME_WORD.measuringTicks),
    },
    heldSubmits: gained(FRAME_WORD.heldSubmits),
    heldSubmitMs: timed > 0 ? gained(FRAME_WORD.heldSubmitMs) / timed : null,
    answerMs: timeStat(wordOf(ring, span, FRAME_WORD.answerMs, true), clockMs),
    answerLateMs: timeStat(lateAnswers(ring, span), clockMs + gpuBoundMs),
    untimedMs: timeStat(wordOf(ring, span, FRAME_WORD.untimedMs, true), gpuBoundMs),
    pace: paceOf(ring, span, refreshMs),
  }
}

/** The window of the frames of `frames` and their samples (`TimeWindow`). */
function windowOf(time: TimeRecord, frames: RowSpan): TimeWindow {
  const ring = time.frames,
    clockMs = cpuClockResolutionMs()
  const last = rowStillAt(ring, ring.filed - 1)
  const refreshMs = last < 0 ? null : finiteOrNull(ring.rows![last + FRAME_WORD.refreshMs]),
    budgetMs = last < 0 ? null : finiteOrNull(ring.rows![last + FRAME_WORD.budgetMs])
  const { images, intervals } = framesOf(ring, frames)
  const gpu = gpuOf(time, frames),
    gpuBoundMs = gpu.frame?.boundMs ?? nanosecondsToMs(time.quantumNs)
  const cadence = cadenceOf(ring, frames, refreshMs, [clockMs, gpuBoundMs])
  return {
    frames: spanFrames(frames),
    quantumNs: time.quantumNs || null,
    cpuClockMs: clockMs,
    refreshMs,
    budgetMs,
    frame: explainWindow({
      images,
      intervals,
      refreshMs,
      cpuMs: timeStat(wordOf(ring, frames, FRAME_WORD.cpuMs, true), clockMs),
      gpuMs: gpu.frame,
      besideMs: gpu.outside?.mean ?? null,
      intervalBoundMs: clockMs,
      cadence,
    }),
    images,
    cpu: cpuOf(ring, frames, clockMs),
    gpu,
    cadence,
  }
}

/** Whether a frame's row, by its index, is settled: its session filed a later row, whose interval
 *  is its own, or is gone (`TimeRecord.timers`), and no GPU sample of its round, nor of a round
 *  before it, is in flight in its session — each session asked once a read; a row of no round
 *  (NaN: a capture's frame) waits for no sample. */
function settledOf(time: TimeRecord) {
  const pending = new Map<number, number>()
  return (k: number) => {
    const ring = time.frames,
      rows = ring.rows!,
      at = rowAt(ring, k),
      session = rows[at + FRAME_WORD.session],
      timers = time.timers.get(session)
    if (timers && nextOfSession(ring, k) < 0) return false
    let oldest = pending.get(session)
    if (oldest === undefined) pending.set(session, (oldest = timers?.pending() ?? Infinity))
    return !(rows[at + FRAME_WORD.round] >= oldest)
  }
}

/**
 * A reader of the frame's time (`world.diagnostic.time.open()`): it asks the timers its `every`
 * (`TimeRecord.readers`), from the next frame each frame files its row and each GPU sample its
 * passes, the work outside the images timed; the last one closed stops it all and gives the rows
 * back. Each reader reads the frames since it opened or last read, its own window
 * (`openRowWindow`), and the samples joined to them: the frames in the record's order up to the
 * first not settled (`settledOf`: a frame whose interval, the next of its session's, or whose
 * samples are still to come), left for the next read; each frame once, dropped by `close`; `flush`
 * waits for every sample in flight. The stats and the names are built here, on read, never on the frame path, and the
 * read's own time is the instrument's (`TimeRecord.selfMs`). One that asks `drawStill` asks
 * every session's forced draws too (`TimeRecord.drawStill`), released with it.
 */
export function openTime(time: TimeRecord, options: TimeOptions = {}): TimeHandle {
  const release = time.readers.ask(options.every ?? 1),
    still = options.drawStill ? time.drawStill.ask(1) : undefined
  const frames = openRowWindow(time.frames, () => {
    release()
    still?.()
    releaseRows(time)
  })
  return {
    read() {
      const started = cpuNow()
      const span = frames.take(0, settledOf(time))
      const window = span && windowOf(time, span)
      time.selfMs += msSince(started)
      time.selfSteps++
      return window
    },
    flush: async () => void (await Promise.all([...time.timers.values()].map((t) => t.flush()))),
    close: () => frames.close(),
  }
}
