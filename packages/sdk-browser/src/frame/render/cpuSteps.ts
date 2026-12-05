import { cpuNow, msSince } from '../../diagnostic/time/stopwatch.ts'
import { CPU_STEP } from '../../diagnostic/time/stage/cpuStepTable.ts'
import { BOUNDS_AT, FILE_ROWS, FRAME_WORD } from '../../diagnostic/time/record.ts'
import { timeRead } from '../../diagnostic/time/filing.ts'
import { fileRow } from '../../diagnostic/rowRing.ts'
import { VERDICT } from '../../diagnostic/why/names.ts'
import { timedForSlot } from '../loop/slotShown.ts'
import { gpuFrameCostSnapshot } from '../../diagnostic/time/costAudit.ts'
import type { HostCpuStep } from '../../session/host/cpuProfile.ts'
import { debugMode } from '../../session/host/debugMode.ts'
import { viewProbeSettingsOf } from '../../lighting/bounce/screen/settingsOf.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** Attaches the image's counters to the public per-stage profile, when it is mounted. */
function recordStages(rt: WebgpuPagesRuntime) {
  const { timing, lights, bounce } = rt,
    { stages } = timing.profiler
  if (!stages) return
  const tiles = rt.vis.textures?.counters
  if (tiles)
    stages.setCounts('textures', {
      tilesRequested: tiles.requested,
      tilesAtLevel: tiles.atLevel,
      missingLevels: Math.round(tiles.missingAverage * 100),
      tilesServed: rt.vis.textures!.residency.tally.served,
      tilesPending: tiles.pending,
      tilesDeferred: tiles.deferred,
    })
  if (!tiles?.worked)
    stages.setReason('textures', {
      cpu: 'no image feedback: no tile to serve',
      gpu: 'transfers go through the GPU queue, with no timestamped pass',
    })
  stages.setCounts('lightLists', { activeLights: lights.lightsActive })
  // What bounce actually did: probes, never a duration. Every drawn image runs the pass; a held
  // frame draws nothing, so the stage stays "unmeasured" and not zero.
  stages.setCounts('bounce', {
    probesUpdated: bounce.probesUpdated,
    cascadeProbes: bounce.probes?.cascades.probes ?? 0,
    // Probes alive, taken by the cells the image reads; and, of those, the ones that hold nothing
    // yet: zero once the light the image reads is filled.
    liveProbes: bounce.probes?.stats.live ?? 0,
    unfilledProbes: bounce.probes?.stats.unfilled ?? 0,
    // The count a frame traces, the probes never traced first.
    probesPerFrame: viewProbeSettingsOf(rt).cache.budget,
  })
  if (!bounce.probes)
    stages.setReason('bounce', {
      cpu: bounce.reason ?? 'bounce absent',
      gpu: bounce.reason ?? 'bounce absent',
    })
  // Diagnostic only: transparent overdraw count, when the variant mounts it. The per-pixel maximum
  // is not measurable by occlusion query: it is not published.
  const overdraw = rt.blendState.overdraw
  if (overdraw)
    stages.setCounts('transparents', overdraw.pull(rt.gpu.targetSize[0] * rt.gpu.targetSize[1]))
  // Occupancy of the cut: how many clusters the DAG holds, how many the frustum and nodes reject,
  // how many the cut keeps. That ratio says what a kernel that visits every cluster costs versus
  // only the live ones.
  stages.setCounts('selection', {
    clustersRejected: rt.run.frustumRejected,
    pagesWanted: rt.run.visible,
    dagClusters: rt.run.gpuSelection?.pageCount ?? 0,
  })
  stages.setCounts('animations', timing.worldCounts)
  timing.encodeCounts.drawCalls = rt.run.gpuDrawCalls
  timing.encodeCounts.blendDrawCalls = rt.run.blendDrawCalls
  timing.encodeCounts.computeDispatches = rt.run.gpuComputeDispatches
  stages.setCounts('encode', timing.encodeCounts)
}

/**
 * Publishes where the image's CPU time went, on the cadence of the progress diagnostic: a measured
 * loop renders without ever flushing, and the profile is exactly what such a loop needs.
 */
function publishCpuProfile(rt: WebgpuPagesRuntime) {
  const { timing, run, diag } = rt
  if (
    (diag.traceEnabled && !debugMode()) ||
    !timing.cpuSample ||
    run.frame === timing.lastCpuLogFrame
  )
    return
  const now = cpuNow()
  if (now - timing.lastCpuLogMs < 2000) return
  timing.lastCpuLogMs = now
  timing.lastCpuLogFrame = run.frame
  const details = {
    ...timing.cpuSample,
    steps: timing.publishedSteps.read(),
    audit: gpuFrameCostSnapshot(rt),
  }
  diag.engineDiagnostic('cpu-timing', 'CPU timings measured in the engine', details)
}

/**
 * Files the frame into the world's record of the frame's time as its bounds decided
 * (`WebgpuTimingState.fileRows`, `endCpuFrame`): while a reader is open (`world.diagnostic.time`,
 * `world.openCpuSteps`), or its bound row is profiled. Its main image's number at its entry
 * (`mainFrame`) and its main view's verdict (`run.frameVerdict`, the main view's once the views
 * beside it gave theirs back), the round it ran (`frameRound`: NaN for a frame with no main view's
 * entry, a capture's, so no sample joins it), the interval and refresh
 * of the main view's clock, its main-thread time `cpuMs`, the instrument's own time since the
 * frame before and the clock differences it sums, the image timer's tallies, and its bound row
 * when it filed one, said profiled or not. A few stores, nothing made; what the GPU samples bring
 * is joined as they land. Closed, one test.
 */
export function fileFrameTimeOf(rt: WebgpuPagesRuntime, cpuMs: number) {
  const { timing } = rt,
    files = timing.fileRows
  if (!files) return void (timing.frameRound = Number.NaN)
  timing.fileRows = FILE_ROWS.none
  const round = timing.frameRound
  timing.frameRound = Number.NaN
  // A session whose world keeps no record (a bare profile's) files nowhere.
  const { time } = rt.context
  if (!time) return
  const started = cpuNow()
  const { scale } = rt.views.main,
    tally = timing.gpuTiming?.tally
  const at = fileRow(time.frames),
    rows = time.frames.rows!
  rows.fill(Number.NaN, at, at + time.frames.width)
  rows[at + FRAME_WORD.session] = timing.timeSession
  rows[at + FRAME_WORD.frame] = timing.mainFrame
  rows[at + FRAME_WORD.image] = timing.mainImage
  rows[at + FRAME_WORD.atMs] = timing.mainAtMs
  rows[at + FRAME_WORD.round] = round
  rows[at + FRAME_WORD.verdict] = VERDICT[rt.run.frameVerdict]
  // An image drawn for its slot: its row takes its verdict at its present (`slotShown.ts`).
  if (rt.run.frameVerdict === 'drawnOwed')
    timedForSlot(rt.run, timing.mainImage, time.frames.filed - 1)
  rows[at + FRAME_WORD.profiled] = files === FILE_ROWS.profiled ? 1 : 0
  rows[at + FRAME_WORD.intervalMs] = scale.frameIntervalMs ?? Number.NaN
  rows[at + FRAME_WORD.refreshMs] = scale.refreshMs ?? Number.NaN
  rows[at + FRAME_WORD.cpuMs] = cpuMs
  rows[at + FRAME_WORD.sampledFrames] = tally?.sampledFrames ?? Number.NaN
  rows[at + FRAME_WORD.droppedSamples] = tally?.droppedSamples ?? Number.NaN
  if (files >= FILE_ROWS.bounds) rows.set(timing.profiler.row, at + BOUNDS_AT)
  rows[at + FRAME_WORD.instrumentMs] = time.selfMs + msSince(started)
  rows[at + FRAME_WORD.instrumentSteps] = time.selfSteps + 1
  time.selfMs = time.selfSteps = 0
}

/** Deposits the duration of a host-sampled step: arrivals, wait, retain, submit. */
export function hostCpuStep(rt: WebgpuPagesRuntime, step: HostCpuStep, ms: number) {
  rt.timing.profiler.row[CPU_STEP[step]] = ms
}

/** Whether the image's CPU time is profiled: the stage profile mounted, a channel listening, or
 *  debug mode. */
export const cpuProfiled = (rt: WebgpuPagesRuntime) =>
  rt.timing.profiler.stages || rt.diag.listened || debugMode()

/**
 * Closes the image on the host side, and decides what its frame files (`fileRows`): bounds the
 * host samples after the render belong to the image that just drew, so the row is ranked only
 * here, and filed with its frame (`fileFrameTimeOf`), into the world's record of the frame's time,
 * the one ring every bound window reads. An image that has not filled a row — an image waiting for
 * coverage — deposits nothing rather than a row of zeros. Nor does an image no one profiles or
 * reads: the bound rows are filed in debug mode, for the stage profile, or for a listened channel,
 * which publishes them; and while a reader of the frame's time is open (`world.diagnostic.time`,
 * `openCpuSteps`), which reads the frame's row whatever it filed.
 */
export function endCpuFrame(rt: WebgpuPagesRuntime) {
  const { timing, run } = rt
  const filled = timing.rowFilled
  timing.rowFilled = false
  const profiled = filled && !!cpuProfiled(rt),
    read = timeRead(rt.context.time)
  timing.fileRows = profiled
    ? FILE_ROWS.profiled
    : !read
      ? FILE_ROWS.none
      : filled
        ? FILE_ROWS.bounds
        : FILE_ROWS.row
  if (timing.fileRows < FILE_ROWS.bounds) return
  const { profiler } = timing
  profiler.record(run.frame, profiler.row[CPU_STEP.totalMs], profiled)
  if (!profiled) return
  recordStages(rt)
  publishCpuProfile(rt)
}
