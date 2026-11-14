import { readShadingSetting } from '../../../../sdk-core/src/contracts/shadingOptions.ts'
import { createGpuTiming } from '../../diagnostic/time/gpu/timing.ts'
import { addGpuPasses, bounceGpuMs } from '../../diagnostic/time/stage/mapping.ts'
import { passBlockMs } from '../../gpu/core/passBlocks.ts'
import { DYNAMIC_RESOLUTION_RULES } from '../../../../sdk-core/src/contracts/dynamicResolutionOptions.ts'
import { resolveSettingsInto } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { NO_TIMING } from '../scale/dynamicResolution.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { createGpuLog, gpuLogAsked } from '../../diagnostic/time/gpuLog.ts'
import type { GpuTimingSample } from '../../diagnostic/time/gpu/types.ts'
import { viewGroup, type WebgpuView } from '../backend/state/view.ts'
import { vsmRenderMs } from '../../lighting/shadows/vsm/frame/vsmStats.ts'
import { debugCadence, profileAsked } from '../../session/host/debugMode.ts'
import { cpuProfiled } from '../render/cpuSteps.ts'
import { OUTSIDE_VIEW } from '../../diagnostic/time/record.ts'
import { besideView, fileGpuSample, joinIdle, samplesRead } from '../../diagnostic/time/filing.ts'
import {
  createOutsideTimer,
  disposeOutside,
  nextOutsideRound,
  releaseOutside,
  timeOutside,
} from '../../diagnostic/time/gpu/outside.ts'
import { createCadence, NEVER, READER_EVERY } from '../../diagnostic/time/gpu/cadence.ts'
import { oldestPending } from '../../diagnostic/time/gpu/timingState.ts'
import { createTimeline, type Timeline } from '../../diagnostic/time/gpu/timeline.ts'
import type { GpuTiming } from '../../diagnostic/time/gpu/timing.ts'
import { imageAtMs } from '../../diagnostic/time/imageClock.ts'
import { accountOf, deviceTimed } from '../loop/deviceAccount.ts'

/** The session's cadence (`../../diagnostic/time/gpu/cadence.ts`): it follows its world's readers
 *  of the frame's time and the page's debug mode, and asks, for the session's life, every image
 *  for a trace, three for the stage profile (enough samples for an honest p95), `READER_EVERY`
 *  for a listened channel, `?profile` and the GPU log — the address read here, once. */
function sessionCadence(rt: WebgpuPagesRuntime) {
  const { time } = rt.context
  const cadence = createCadence(time ? [time.readers, debugCadence] : [debugCadence])
  if (rt.diag.traceEnabled) cadence.ask(1)
  if (rt.timing.profiler.stages) cadence.ask(3)
  if (rt.diag.listened || profileAsked() || gpuLogAsked()) cadence.ask(READER_EVERY)
  return cadence
}

/**
 * The cadence the render-scale controller samples the session's images at, exactly as with no
 * reader: read at an image's first timed submission, its bounds at each (a page may ask `'auto'`
 * after the session opened). Every main image it measures — its `steered`, which `drawFrameAt` wrote
 * before that submission —, `UNMEASURED_EVERY` one it does not (a texture convergence's); every
 * image of a view drawn beside the main one (`beside`), its time read by the next measured one
 * (`besideMs`). At a fixed render scale, every one while the default fraction's guard holds the
 * scale under it (`ScaleControl.guarding`), as the controller's own: it steps down as soon as the
 * middle of its nine newest times passes its target, five images on, where one in twelve and its
 * neighbour read that middle a second late; one in `READER_EVERY` and its neighbour while the frame
 * pace wants its frames' cost (`ScaleControl.pacing`) — every one while the pace's schedule has
 * less room than its margin and the reading's noise (`ScaleControl.timesEvery`), so that a rise is
 * read before it takes that room —, else none (`NEVER`). It alone consumes these samples
 * (`feedScale`); the readers' cadence (`readersEvery`) only adds samples of their own.
 */
const controllerEvery = (rt: WebgpuPagesRuntime, beside: boolean) => () => {
  const { scale } = rt.views.main
  if (!scale.bounds.auto)
    return scale.guarding || scale.timesEvery ? 1 : scale.pacing ? READER_EVERY : NEVER
  return beside || scale.steered ? 1 : UNMEASURED_EVERY
}

/** What the readers ask of the session's timers (`WebgpuTimingState.cadence`): `NEVER` with none. */
const readersEvery = (rt: WebgpuPagesRuntime) => () => rt.timing.cadence?.every ?? NEVER

/** The cadence of an image the controller does not measure: a third of them, the image after
 *  each sampled one sampled too (`openImage`), so a lost sample never leaves the timer silent for
 *  `HISTORY` images (`tickScale`). */
const UNMEASURED_EVERY = 6

/** What a sample says of its image, written into the timing group of the view that drew it: the
 *  public metric carries the contract's fields only; the diagnostic keeps the full context. */
function noteSample(timing: WebgpuView['timing'], sample: GpuTimingSample) {
  timing.lastGpuPassMs = {
    frame: sample.frame,
    totalMs: sample.totalMs,
    passes: sample.passes,
    ...(sample.error ? { error: sample.error } : {}),
  }
  timing.lastGpuFrameMs = sample.submittedMs
  timing.lastGpuHostGapMs = sample.hostGapMs
  timing.lastGpuIdleMs = sample.idleBetweenMs
}

/** The GPU milliseconds a frame spends beside its main image: each view drawn beside it
 *  (`../backend/state/persistentView.ts`), its last image's time over the frames it is drawn on. */
function besideMs(rt: WebgpuPagesRuntime) {
  let ms = 0
  for (const view of rt.views.persistent)
    if (!view.parked)
      ms += (viewGroup(rt, view, 'timing').lastGpuFrameMs ?? 0) / Math.max(1, view.every ?? 1)
  return ms
}

/** The GPU time of the passes that build the visibility buffer in the main view's image `sample`
 *  describes, which the cut's edge scale is fitted to (`edge.budgetMs`): the main view's alone, the
 *  one whose cut the fraction scales. `NO_TIMING` where the sample holds none. */
const edgeMsOf = (sample: GpuTimingSample) => passBlockMs(sample, 'visibility') ?? NO_TIMING

/** The GPU time of the shadow raster in the sample, from the beginning of its first pass to the end of
 *  its last (`vsmRenderMs`), which the shadows' compute budget is fitted to (`vsm.budgetMs`,
 *  `shadowDynamicResolutionTimeBudgetMs`). `NO_TIMING` where the sample holds no usable time. */
const vsmMsOf = (sample: GpuTimingSample) => vsmRenderMs(sample) ?? NO_TIMING

/** What a sample hands the dynamic resolution: the settings now, the frame's GPU busy time — never
 *  the CPU's: the time the submissions cover, the host gaps between them left out (a gap is the
 *  host's, no lower resolution shortens it), and the views drawn beside the main image with it,
 *  since the frame's GPU time holds all of its GPU work; an image a pass's pair could not be read
 *  in holds no whole time: none, as a frame with no GPU timing yet is skipped — and the time of
 *  the cut and its raster, and the time of the shadow raster's passes, measured whether or not a
 *  budget asks for them (`recordFrame` keeps 0 for one that does not) —, and whether the image
 *  was drawn as one of the frame pace's paced frames, recorded with it (`scalePaced`). */
function feedScale(rt: WebgpuPagesRuntime, sample: GpuTimingSample) {
  const { scale } = rt.views.main,
    busy = sample.pairs.invalid === 0 ? sample.submittedMs : null,
    gpu = busy === null ? null : busy + besideMs(rt)
  resolveSettingsInto(DYNAMIC_RESOLUTION_RULES, rt.context, scale.rules)
  // The loop's account of the device, told what its image really ran (`../loop/deviceAccount.ts`).
  if (gpu !== null && typeof sample.round === 'number')
    deviceTimed(accountOf(rt.run), sample.round, gpu)
  scale.observe(
    gpu,
    sample.renderScale as number,
    sample.scaleSteered !== false,
    edgeMsOf(sample),
    vsmMsOf(sample),
    sample.scalePaced !== false,
  )
  // The device's own time before an image queued behind the one before it (`untimedMs`).
  if (typeof sample.untimedMs === 'number') scale.untimed(sample.untimedMs)
}

/** Whether a sampled image times each step apart (`gpuTimingDetail`). */
const detailApart = (rt: WebgpuPagesRuntime) => () => readShadingSetting(rt, 'gpuTimingDetail')

/** What a main image's sample does: the dynamic resolution's when of its cadence (never one
 *  sampled for the readers alone), the record's row, the GPU log, the bounce stage, the stage
 *  profile, and the channel. */
function onMainSample(rt: WebgpuPagesRuntime, sample: GpuTimingSample, gpuLog?: GpuLog) {
  const { timing, diag } = rt
  const main = viewGroup(rt, rt.views.main, 'timing')
  noteSample(main, sample)
  const { time } = rt.context
  if (samplesRead(time)) fileGpuSample(time, timing.timeSession, 0, sample)
  gpuLog?.(rt, sample)
  if (!sample.readerOnly) feedScale(rt, sample)
  // The bounce stage's duration, the per-pass profile's: a measure the metrics publish, never a control.
  const bounceMs = bounceGpuMs(main.lastGpuPassMs)
  if (bounceMs !== null && bounceMs > 0) rt.bounce.passMs = bounceMs
  // The sample describes an image already past: it is filed by stage without ever blocking this one.
  // The image envelope is published separately: on a device that overlaps passes, the sum of stages
  // exceeds the image, and it is the envelope that tells the truth about its duration.
  const { stages } = timing.profiler
  if (stages) {
    stages.frameGpu((add) => addGpuPasses(main.lastGpuPassMs, add))
    if (sample.submittedMs !== null) stages.pushImageGpu(sample.submittedMs)
  }
  const phase = sample.error ? 'gpu-timing-unavailable' : 'gpu-timing',
    message = sample.error ? 'GPU timing unavailable' : 'GPU timings measured per pass'
  diag.engineDiagnostic(phase, message, sample)
  if (diag.traceEnabled)
    diag.traceDiagnostic(phase, message, () => ({
      submission: sample.submission ?? null,
      ...sample,
    }))
}

type GpuLog = ReturnType<typeof createGpuLog>

/** The main image `frame`'s idle, of round `round`, corrected by the work between the images told
 *  after it was read (`Timeline.between`), `spans` of it taken off: the metrics' and the record's,
 *  where the image is still theirs. */
function correctIdle(
  rt: WebgpuPagesRuntime,
  frame: number,
  round: number,
  idleMs: number,
  spans: number,
) {
  const main = viewGroup(rt, rt.views.main, 'timing')
  if (main.lastGpuPassMs?.frame === frame) main.lastGpuIdleMs = idleMs
  const { time } = rt.context
  if (time) joinIdle(time, rt.timing.timeSession, round, idleMs, spans)
}

/** Starts the per-pass GPU timer and reports whether the device can measure at all. The session
 *  takes its number in its world's record of the frame's time and its cadence (`sessionCadence`),
 *  its timeline every timer of it shares (`WebgpuTimingState.timeline`), and follows the readers of
 *  that time to time its work outside the images (`followTime`). */
export function prepareGpuTiming(rt: WebgpuPagesRuntime, gpuDevice: GPUDevice) {
  const { timing, diag } = rt,
    { time } = rt.context
  if (time) timing.timeSession = ++time.sessions
  timing.cadence = sessionCadence(rt)
  // The address is read once: the log is made only where it asks.
  const gpuLog = gpuLogAsked() ? createGpuLog(gpuDevice) : undefined
  timing.logFrame = gpuLog?.frame
  const timeline = createTimeline((frame, round, idleMs, spans) =>
    correctIdle(rt, frame, round, idleMs, spans),
  )
  timing.timeline = timeline
  const gpuTiming = createGpuTiming(gpuDevice, {
    sampleEveryFrames: controllerEvery(rt, false),
    readers: readersEvery(rt),
    apart: detailApart(rt),
    timeline,
    round: roundOf(rt),
    grid: () => samplesRead(rt.context.time),
    onSample: (sample) => onMainSample(rt, sample, gpuLog),
  })
  timing.gpuTiming = gpuTiming
  if (time) time.timers.set(timing.timeSession, timersOf(rt, gpuTiming))
  if (gpuTiming.supported) followTime(rt, gpuDevice, timeline)
  const timingStats = gpuTiming.stats()
  diag.engineDiagnostic('gpu-timing-status', 'Availability of per-pass GPU timings', {
    version: 1,
    available: gpuTiming.supported,
    reason: gpuTiming.supported ? null : 'timestamp-query-unavailable',
    method: 'timestamp-query',
    sampleEveryFrames: timingStats.sampleEveryFrames,
    maxPending: timingStats.maxPending,
    queryCount: timingStats.queryCount,
    scope: 'selection-and-render-passes',
    excludes: [
      'uploads and copies',
      'the work submitted outside the images, timed only while the frame time is read',
      'CPU work',
      'presentation latency',
    ],
    stats: timingStats,
  })
}

/** The round an image of the session opens in: the session's frame counter, whichever view
 *  draws it (`WebgpuTimingState.round`). */
const roundOf = (rt: WebgpuPagesRuntime) => () => rt.timing.round

/** The image timers of the session: the main image's, and the views' drawn beside it. */
function imageTimers(rt: WebgpuPagesRuntime, images: GpuTiming) {
  const views = rt.views.persistent.map((view) => viewGroup(rt, view, 'timing').gpuTiming)
  return [images, ...views].filter((timer) => timer !== undefined)
}

/** What the record asks of the session's timers while it lives (`TimeRecord.timers`), the image
 *  timers' and the work outside the images' while timed: the oldest round with a sample in flight
 *  in any of them — the round under way when admitted, its work still to come —, a promise held
 *  once every one has landed, and whether the session's frames file bound rows for a profile
 *  (`cpuProfiled`). */
function timersOf(rt: WebgpuPagesRuntime, images: GpuTiming) {
  return {
    pending() {
      const timer = rt.timing.outside
      let oldest = timer ? oldestPending(timer.state) : Infinity
      if (timer?.admitted) oldest = Math.min(oldest, timer.round)
      for (const image of imageTimers(rt, images)) oldest = Math.min(oldest, image.oldestPending())
      return oldest
    },
    flush: async () =>
      void (await Promise.all([
        rt.timing.outside?.state.reading,
        ...imageTimers(rt, images).map((timer) => timer.flush()),
      ])),
    profiled: () => !!cpuProfiled(rt),
  }
}

/** The work outside the images the engine times for its own weighing: one round in
 *  `READER_EVERY` while the render scale is a controller's, the frame pace wants its frames' cost
 *  (`ScaleControl.pacing`) or the default fraction's guard holds the scale under it
 *  (`ScaleControl.guarding`), none while a fixed scale's loop keeps up at every refresh. */
const engineOutsideEvery = ({ views }: WebgpuPagesRuntime) => {
  const { scale } = views.main
  return scale.bounds.auto || scale.pacing || scale.guarding ? READER_EVERY : NEVER
}

/** The cadence the work outside the images is admitted at: the engine's, or the readers' while one
 *  of them reads the frame's time (`samplesRead`), the denser. */
const outsideEvery = (rt: WebgpuPagesRuntime) =>
  Math.min(engineOutsideEvery(rt), samplesRead(rt.context.time) ? rt.timing.cadence!.every : NEVER)

/**
 * The session times the work it submits outside its images from its first frame
 * (`../../diagnostic/time/gpu/outside.ts`), through its handle's hook, a round each main frame,
 * admitted alone at the engine's cadence or its readers', the denser (`outsideEvery`), on the
 * session's timeline: what the device runs each frame beside the image, which the frame pace and
 * the render scale weigh a frame on (`ScaleControl.between`), whether a reader of the frame's time
 * is open or not; a reader's own record files its samples while one is (`samplesRead`). No round
 * the engine nor a reader asks runs: nothing made, the timer's query set and readbacks made at its
 * first round. A device that is no session's handle takes no hook: no round runs, the work outside
 * the images unmeasured, never a measured 0. The last reader closed where the engine asks no round,
 * the round under way is dropped unread (`releaseOutside`).
 */
function followTime(rt: WebgpuPagesRuntime, device: GPUDevice, timeline: Timeline) {
  const { timing } = rt,
    { time } = rt.context
  if (!time) return
  const timer = createOutsideTimer(device, {
    timeline,
    grid: () => samplesRead(time),
    onSample: (sample) => {
      if (samplesRead(time)) fileGpuSample(time, timing.timeSession, OUTSIDE_VIEW, sample)
      if (sample.submittedMs !== null && !sample.error)
        rt.views.main.scale.between(sample.submittedMs)
    },
  })
  if (!timeOutside(device, timer)) return disposeOutside(timer)
  nextOutsideRound(timer, timing.round, NEVER)
  timing.outside = timer
  // The last reader closed: a round the engine does not ask is dropped at once, never read.
  const unfollow = time.readers.follow(() => {
    if (!samplesRead(time) && engineOutsideEvery(rt) === NEVER) releaseOutside(timer)
  })
  timing.unfollowTime = () => {
    unfollow()
    timing.outside = undefined
    timeOutside(device, null)
    disposeOutside(timer)
  }
}

/** The session's timers let go: the hook off, the readers and the page no more followed, nor the
 *  readers that draw a still view (`WebgpuTimingState.forced`). */
export function disposeTiming(rt: WebgpuPagesRuntime) {
  const { timing } = rt
  timing.gpuTiming?.dispose()
  timing.unfollowTime?.()
  timing.cadence?.detach()
  timing.forced.detach()
  rt.context.time?.timers.delete(timing.timeSession)
}

/** The world's frame begins, before any view of it is drawn (the mirrors, the sky meshes and the
 *  custom depth drawn aside first, then the main view, then the page's views): the main image's
 *  number and time on the world's clock (`ImageClock`), which every image of the frame is stamped
 *  with; a capture drawn aside later keeps them. */
export function stampMainImage({ timing }: WebgpuPagesRuntime) {
  timing.mainImage = timing.clock.images
  timing.mainAtMs = imageAtMs(timing.clock)
}

/** The main view's frame begins, held or drawn: its image's number is kept for the frame's row
 *  (`mainFrame`), its round moves on (`round`, the frame's own: `frameRound`), and, where the work
 *  outside the images is timed, the round under way closes and this one is admitted or refused
 *  alone, at the engine's cadence or the readers' (`outsideEvery`, `nextOutsideRound`). The images are sampled at their own first
 *  submission, by nothing of this round (`../../diagnostic/time/gpu/admission.ts`). */
export function beginTimingFrame(rt: WebgpuPagesRuntime) {
  const { timing } = rt
  timing.mainFrame = rt.run.frame
  timing.frameRound = ++timing.round
  if (timing.outside) nextOutsideRound(timing.outside, timing.round, outsideEvery(rt))
}

/** The GPU timer of a view drawn beside the main one, sampled at the main one's cadence: what its
 *  images cost, its own metrics (`../io/metrics.ts`), its share of the frame's budget
 *  (`besideMs`), and, while a reader of the frame's time is open, its samples in the world's
 *  record under its role and index (`besideView`). None where the device times nothing. */
export function createViewGpuTiming(rt: WebgpuPagesRuntime, device: GPUDevice, view: WebgpuView) {
  if (!rt.timing.gpuTiming?.supported) return undefined
  return createGpuTiming(device, {
    sampleEveryFrames: controllerEvery(rt, true),
    readers: readersEvery(rt),
    apart: detailApart(rt),
    // Its images run between the main ones: on the session's timeline, their spans no idle.
    timeline: rt.timing.timeline,
    between: true,
    round: roundOf(rt),
    onSample: (sample) => {
      noteSample(viewGroup(rt, view, 'timing'), sample)
      const { time } = rt.context
      if (samplesRead(time))
        fileGpuSample(time, rt.timing.timeSession, besideView(view.role, view.index), sample)
    },
  })
}
