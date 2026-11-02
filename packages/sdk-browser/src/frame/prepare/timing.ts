import { readShadingSetting } from '../../../../sdk-core/src/contracts/shadingOptions.ts'
import { createGpuTiming } from '../../diagnostic/time/gpu/timing.ts'
import { addGpuPasses, bounceGpuMs } from '../../diagnostic/time/stage/mapping.ts'
import { passBlockMs } from '../../gpu/core/passBlocks.ts'
import { DYNAMIC_RESOLUTION_RULES } from '../../../../sdk-core/src/contracts/dynamicResolutionOptions.ts'
import { resolveSettingsInto } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { NO_TIMING } from '../scale/dynamicResolution.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { createGpuLog } from '../../diagnostic/time/gpuLog.ts'
import type { GpuTimingSample } from '../../diagnostic/time/gpu/types.ts'
import { viewGroup, type WebgpuView } from '../backend/state/view.ts'
import { vsmRenderMs } from '../../lighting/shadows/vsm/frame/vsmStats.ts'

/** Trace samples every image; the per-stage profile needs enough samples for an honest p95;
 *  without either, the original cadence is kept as-is. The render-scale controller reads every
 *  image it measures (`../scale/scaleControl.ts`), its bounds read at each frame: a page may ask
 *  `'auto'` after the session opened. A main image it does not measure — its `steered`, which
 *  `drawFrameAt` wrote before the image's first timed encoder opens: one of a texture convergence —
 *  is sampled at `UNMEASURED_EVERY`; the views drawn beside it, before it, every image, their time
 *  read by the next measured one (`besideMs`). */
const sampleEvery = (rt: WebgpuPagesRuntime) => () => {
  if (rt.diag.traceEnabled) return 1
  const { main, active } = rt.views,
    { auto } = main.scale.bounds
  if (auto && (active !== main || main.scale.steered)) return 1
  if (rt.timing.profiler.stages) return 3
  return auto ? UNMEASURED_EVERY : 12
}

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
 *  budget asks for them (`recordFrame` keeps 0 for one that does not). */
function feedScale(rt: WebgpuPagesRuntime, sample: GpuTimingSample) {
  const { scale } = rt.views.main,
    busy = sample.pairs.invalid === 0 ? sample.submittedMs : null
  resolveSettingsInto(DYNAMIC_RESOLUTION_RULES, rt.context, scale.rules)
  scale.observe(
    busy === null ? null : busy + besideMs(rt),
    sample.renderScale as number,
    sample.scaleSteered !== false,
    edgeMsOf(sample),
    vsmMsOf(sample),
  )
}

/** Whether a sampled image times each step apart (`gpuTimingDetail`). */
const detailApart = (rt: WebgpuPagesRuntime) => () => readShadingSetting(rt, 'gpuTimingDetail')

/** Starts the per-pass GPU timer and reports whether the device can measure at all. */
export function prepareGpuTiming(rt: WebgpuPagesRuntime, gpuDevice: GPUDevice) {
  const { timing, diag } = rt
  const gpuLog = createGpuLog(gpuDevice)
  timing.logFrame = gpuLog.frame
  const gpuTiming = createGpuTiming(gpuDevice, {
    sampleEveryFrames: sampleEvery(rt),
    apart: detailApart(rt),
    onSample: (sample) => {
      const main = viewGroup(rt, rt.views.main, 'timing')
      noteSample(main, sample)
      gpuLog(rt, sample)
      feedScale(rt, sample)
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
    },
  })
  timing.gpuTiming = gpuTiming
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
    excludes: ['uploads and copies', 'CPU work', 'presentation latency'],
    stats: timingStats,
  })
}

/** The GPU timer of a view drawn beside the main one, sampled at the main one's cadence: what its
 *  images cost, its own metrics (`../io/metrics.ts`), and its share of the frame's budget
 *  (`besideMs`). None where the device times nothing. */
export function createViewGpuTiming(rt: WebgpuPagesRuntime, device: GPUDevice, view: WebgpuView) {
  if (!rt.timing.gpuTiming?.supported) return undefined
  return createGpuTiming(device, {
    sampleEveryFrames: sampleEvery(rt),
    apart: detailApart(rt),
    onSample: (sample) => noteSample(viewGroup(rt, view, 'timing'), sample),
  })
}
