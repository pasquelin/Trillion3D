import type { EngineCamera } from '../../camera/engineCamera.ts'
import { CPU_STEP } from '../../diagnostic/time/stage/cpuStepTable.ts'
import { cpuProfiled } from './cpuSteps.ts'
import { frameTraceSnapshot } from './trace.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** Files the image's CPU steps into the profile and the sample the progress diagnostic reports. */
export function recordGpuCutTiming(rt: WebgpuPagesRuntime) {
  const { timing, run } = rt,
    m = timing.marks
  const submitMs = m.cpuEnd - m.encodeStart
  timing.lastSubmitMs = submitMs
  const steps = timing.profiler.row
  steps[CPU_STEP.gateMs] = m.gateEnd - m.preStart
  // The pass is timed once, on the clock its millisecond budget is read on: the step files that
  // measure. A pump with no feedback to serve did nothing at all, not zero work — no bound is
  // filed —, and a barrier image pumps nothing: the pass before it is not this image's cost.
  const tiles = rt.vis.textures?.counters
  const pumped = tiles?.worked && !run.textureConverging ? tiles.lastMs : null
  steps[CPU_STEP.tilesPumpMs] = pumped ?? NaN
  steps[CPU_STEP.worldMs] = m.blendStart - m.gateEnd
  steps[CPU_STEP.blendWorldMs] = m.cpuStart - m.blendStart
  steps[CPU_STEP.adoptCutMs] = m.adoptEnd - m.cpuStart
  steps[CPU_STEP.transparentPrepareMs] = timing.transparentPrepareMs
  steps[CPU_STEP.transparentDrawMs] = timing.transparentDrawMs
  // The transparents' encoding is their preparation and their draws: one sum, never a third count.
  const transparentMs = timing.transparentPrepareMs + timing.transparentDrawMs
  steps[CPU_STEP.transparentEncodeMs] = transparentMs
  steps[CPU_STEP.admissionMs] = m.admissionEnd - m.adoptEnd
  steps[CPU_STEP.residencyQueueMs] = m.queueEnd - m.admissionEnd
  steps[CPU_STEP.syncClustersMs] = m.clustersEnd - m.queueEnd
  steps[CPU_STEP.residencyUploadMs] = m.residencyUploadEnd - m.clustersEnd
  steps[CPU_STEP.selectionDispatchMs] = m.selectionEnd - m.tilesEnd
  // Remaining encode excludes submit itself: the two steps never overlap.
  steps[CPU_STEP.encodeRestMs] = Math.max(0, submitMs - transparentMs - timing.lastQueueSubmitMs)
  steps[CPU_STEP.queueSubmitMs] = timing.lastQueueSubmitMs
  steps[CPU_STEP.encodeSubmitMs] = submitMs
  // The row total covers the engine's whole image, prepare included: the `cpuStart` bound only
  // opens the part previous lots timed.
  steps[CPU_STEP.totalMs] = m.cpuEnd - m.preStart
  timing.rowFilled = true
  // The sample is read by the profile's publication and by the frame trace alone.
  if (!cpuProfiled(rt) && !rt.diag.traceEnabled) {
    timing.cpuSample = undefined
    return
  }
  timing.cpuSample = {
    version: 1,
    frame: run.frame,
    submission: run.imageRevision,
    scope: 'backend-render-call',
    totalMs: m.cpuEnd - m.preStart,
    // The cut's own steps, the texture tile pump between them left out (`tilesPumpMs`).
    selectionMs: m.residencyUploadEnd - m.cpuStart + (m.selectionEnd - m.tilesEnd),
    residencyScheduleAndTargetsMs: m.encodeStart - m.selectionEnd,
    encodeSubmitMs: submitMs,
    transparentEncodeMs: transparentMs,
    transparentIncludedIn: 'encodeSubmitMs',
    asyncResidencyWaitMs: null,
    /** Pages the residency path had to touch: the cut's difference, not its size. */
    residencyPagesEntered: run.pagesEntered,
    residencyPagesExited: run.pagesExited,
  }
}

export function traceGpuCutWaiting(rt: WebgpuPagesRuntime) {
  if (!rt.diag.traceEnabled) return
  rt.diag.traceDiagnostic('frame', 'Frame waiting for GPU coverage', {
    frame: rt.run.frame,
    submission: rt.run.imageRevision,
    source: 'gpu',
    coverage: { ready: false },
    selectedTriangles: null,
    submittedTriangles: null,
  })
}

/** The per-frame trace records of a GPU-cut image; both are built lazily and only when tracing. */
export function traceGpuCutFrame(rt: WebgpuPagesRuntime, cam: EngineCamera) {
  const { run, diag } = rt,
    { clusters } = rt.layout,
    { tracking, slots } = rt.setup
  if (!diag.traceEnabled) return
  diag.traceDiagnostic('gpu-selection-current-frame', 'GPU selection consumed by the draw', () => ({
    frame: run.frame,
    submission: run.imageRevision,
    source: 'gpu',
    decision: 'current-frame-mask',
    residentCandidates: clusters.candidateCount,
    readbackPurpose: 'streaming-and-metrics',
    metricsReady: run.gpuMetricsReady,
    /** What the adopted cut's two-pass occlusion held for its post pass, and hid for good. */
    occluded: run.occluded,
    postHidden: run.postHidden,
  }))
  diag.traceDiagnostic('frame', 'Complete WebGPU frame snapshot', () =>
    frameTraceSnapshot(
      rt,
      cam,
      { source: 'gpu', decision: 'current-frame-mask' },
      {
        coverage: {
          // Three bounded samples: trace mode no longer copies the whole cut per image.
          loaded: loadedRecords(rt),
          wanted: tracking.traceRecs('frame.wanted', run.desired),
          shown: run.gpuMetricsReady ? tracking.traceRecs('frame.shown', run.shown) : null,
          ready: rt.services.bootstrapState.ready,
        },
        budget: { slots, limited: run.coverageBudgetLimited },
        selectedTriangles: run.selectedTriangles,
        submittedTriangles: run.gpuMetricsReady ? run.submittedTriangles : null,
        drawCalls: run.gpuDrawCalls,
      },
    ),
  )
}

/** A bounded sample of the records of the resident clusters, for the trace. */
function loadedRecords(rt: WebgpuPagesRuntime) {
  const { clusters, recordOf } = rt.layout,
    { pages, count } = clusters.residentPages()
  const records = Array.from(pages.subarray(0, count), (page) => recordOf(page))
  return rt.setup.tracking.traceRecs('frame.loaded', records, count)
}
