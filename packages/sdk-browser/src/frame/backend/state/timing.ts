import type { GpuPassTimings } from '../../../../../sdk-core/src/contracts/metrics.ts'
import type { createGpuTiming } from '../../../diagnostic/time/gpu/timing.ts'
import type { OutsideTimer } from '../../../diagnostic/time/gpu/outside.ts'
import { createCadence, type Cadence } from '../../../diagnostic/time/gpu/cadence.ts'
import type { Timeline } from '../../../diagnostic/time/gpu/timeline.ts'
import type { SelectionSubmission } from '../../../gpu/core/selection.ts'
import { CPU_STEP_NAMES, CPU_STEP_STAGES } from '../../../diagnostic/time/stage/cpuStepTable.ts'
import {
  createStageProfiler,
  type CpuStepWindow,
  type StageProfiler,
} from '../../../diagnostic/time/stage/profiler.ts'
import type { WEBGPU_STAGES } from '../../../diagnostic/time/stage/passDeclaration.ts'
import { WEBGPU_ENGINE_ID } from '../../../session/engine/factory.ts'
import {
  BOUNDS_AT,
  createTimeRecord,
  FRAME_WORD,
  type TimeRecord,
} from '../../../diagnostic/time/record.ts'
import { imageAtMs, type ImageClock } from '../../../diagnostic/time/imageClock.ts'
import { createAnswers } from '../../loop/cadenceTally.ts'

/** GPU pass timing, the CPU step profile of the image, and the one command buffer an image owns. */
/** The timestamps of one GPU-cut image, written in place as each step ends. */
type GpuCutMarks = Record<
  | 'preStart'
  | 'gateEnd'
  | 'tilesEnd'
  | 'blendStart'
  | 'cpuStart'
  | 'adoptEnd'
  | 'admissionEnd'
  | 'queueEnd'
  | 'clustersEnd'
  | 'residencyUploadEnd'
  | 'selectionEnd'
  | 'encodeStart'
  | 'cpuEnd',
  number
>

export interface WebgpuTimingState {
  gpuTiming: ReturnType<typeof createGpuTiming> | undefined
  /** What the readers of the GPU's time ask of the session's timers (`../../prepare/timing.ts`
   *  `sessionCadence`): one integer read by the frame path; absent until the timer is prepared. */
  cadence: Cadence | undefined
  /** The session's forced draws: 1 while one is asked, `NEVER` with none — then every image a
   *  view of the session would hold still is drawn instead, in the hold, after its decision
   *  (`../../loop/hold.ts` `holdWebgpuFrame`), drawn for `forced` and kept by none. It
   *  follows its world's readers that draw a still view (`TimeRecord.drawStill`); the feedback A/B
   *  asks it for the session's life (`setFeedbackTargetAb`). One integer read by the frame path. */
  forced: Cadence
  /** The timer of the work submitted outside the images (`../../../diagnostic/time/gpu/outside.ts`)
   *  while a reader of the frame's time is open: made at the first, dormant and unset between two. */
  outside: OutsideTimer | undefined
  /** The session's timeline, which every timer of it shares (`../../prepare/timing.ts`); absent
   *  until the timer is prepared. */
  timeline: Timeline | undefined
  /** Stops following the readers of the frame's time; set while the session follows them. */
  unfollowTime: (() => void) | undefined
  /** The session's number in the world's record of the frame's time (`TimeRecord.sessions`), 0
   *  with no record. */
  timeSession: number
  /** The main image's number at its frame's entry (`beginTimingFrame`): the frame's row's, the
   *  one its GPU sample carries, whatever the views beside it number after. */
  mainFrame: number
  /** The world's clock of its images (`TimeRecord.clock`), and the main image's number and time
   *  on it at its frame's entry (`beginTimingFrame`). */
  clock: ImageClock
  mainImage: number
  mainAtMs: number
  /** The session's frame counter, moved on at each main frame's entry, held or drawn
   *  (`beginTimingFrame`): the round of the frame's row, of its work outside the images, and of
   *  every image opened for a sample until the next (`TimingState.round`). */
  round: number
  /** The round the frame under way ran (`beginTimingFrame`), taken by its row and NaN after
   *  (`fileFrameTimeOf`): a frame with no main view's entry — a capture's — files NaN, which no
   *  sample joins, never the round before. */
  frameRound: number
  lastGpuPassMs: GpuPassTimings | null
  lastGpuFrameMs: number | null
  lastGpuHostGapMs: number | null
  /** The last sample's device idle since the image before it (`idleBetweenMs`); `null`
   *  when that sample had no neighbour to measure from. */
  lastGpuIdleMs: number | null
  lastSubmitMs: number | null
  /** The GPU log's per-image feed (`../../../diagnostic/time/gpuLog.ts`); absent until the timer is prepared. */
  logFrame: ((cpuMs: number, rafMs: number | null) => void) | undefined
  /** Duration of the image's only `queue.submit`: encode does not carry it. */
  lastQueueSubmitMs: number
  /** When the main images whose work-done answer a reader times were submitted
   *  (`../../loop/cadenceTally.ts` `askAnswer`). */
  answers: ReturnType<typeof createAnswers>
  /** The image's CPU bounds, and the per-stage profile published by `stageProfile()` when the host
   *  has asked for it (`profiler.stages`). */
  profiler: StageProfiler
  /** The bounds' window the engine's CPU diagnostic reads on its cadence, and the one the host
   *  opens again (`resetStageProfile`) and reads (`cpuSteps`): both over the world's record of the
   *  frame's time, passive — the frames file their bound rows there while profiled or read
   *  (`../../render/cpuSteps.ts`), no window of theirs makes them file —, each reading the rows
   *  of this session filed for a profile alone (`FRAME_WORD.profiled`). */
  publishedSteps: CpuStepWindow
  hostSteps: CpuStepWindow
  /** What the world step walks: counts, never durations. `roots` is the layout's roots;
   *  `rootsUploaded` how many root worlds this image sent — those a call named, every one after a
   *  host walk, none otherwise, so a held or still image, a moving camera's included, reports
   *  zero. */
  worldCounts: { roots: number; rootsUploaded: number }
  /** What encode uploaded and submitted: counts, never durations. */
  encodeCounts: {
    rowsUploaded: number
    itemsUploaded: number
    drawCalls: number
    blendDrawCalls: number
    /** Compute-raster dispatches, counted separately: they are not draw calls. */
    computeDispatches: number
  }
  /** True when the image has filled its bound row and waits to be filed by the host. */
  rowFilled: boolean
  /** What the frame files into the world's record of the frame's time (`FILE_ROWS`), decided where
   *  its bounds are (`endCpuFrame`) and taken by its row (`fileFrameTimeOf`): 0, nothing — the one
   *  test of the closed frame path. */
  fileRows: number
  marks: GpuCutMarks
  lastCpuLogMs: number
  lastCpuLogFrame: number
  cpuSample: Record<string, unknown> | undefined
  transparentEncodeMs: number
  transparentPrepareMs: number
  transparentDrawMs: number
  transparentSpanUploadBytes: number
  /**
   * One image, one command buffer. A frame that drives the GPU cut opens it before the selection and
   * every pass it encodes lands in it, so the driver validates one buffer instead of two and the
   * enclosing GPU span has no host gap left to hold. The buffer the image drops must be settled, not
   * merely forgotten: the selection's readback copy would never run and its slot would stay mapped.
   * Only an image that fills is cut, at its fills (`../../render/imageCut.ts`): this names its last
   * part, the parts before it held to be submitted ahead of it (`cutImage`).
   */
  frameEncoder: GPUCommandEncoder | undefined
  frameSelection: SelectionSubmission | undefined
}

/** Profile of the WebGPU engine; its per-stage profile is mounted on `stages` only when the host
 *  has asked for it. */
function createWebgpuProfiler(stages: typeof WEBGPU_STAGES | undefined): StageProfiler {
  const profiler = createStageProfiler({
    backend: WEBGPU_ENGINE_ID,
    steps: { names: CPU_STEP_NAMES, stages: CPU_STEP_STAGES },
    stages,
    gpuMethod: 'timestamp-query',
  })
  profiler.stages?.setReason('coplanar', {
    cpu: 'decided by the cut, with no bound of their own',
    gpu: 'drawn in the geometry passes, with no pass of their own',
  })
  return profiler
}

/** An image's timestamps, none taken yet. */
const noMarks = (): GpuCutMarks => ({
  preStart: 0,
  gateEnd: 0,
  tilesEnd: 0,
  blendStart: 0,
  cpuStart: 0,
  adoptEnd: 0,
  admissionEnd: 0,
  queueEnd: 0,
  clustersEnd: 0,
  residencyUploadEnd: 0,
  selectionEnd: 0,
  encodeStart: 0,
  cpuEnd: 0,
})

/** An image's encoding counts, nothing encoded yet. */
const noEncodeCounts = (): WebgpuTimingState['encodeCounts'] => ({
  rowsUploaded: 0,
  itemsUploaded: 0,
  drawCalls: 0,
  blendDrawCalls: 0,
  computeDispatches: 0,
})

/** The rows the profile's windows read in `time`: the session numbered `session`'s, filed for a
 *  profile, never a reader's alone (`FRAME_WORD.profiled`). */
const profileRows = (time: TimeRecord, session: () => number) => ({
  ring: time.frames,
  at: BOUNDS_AT,
  profiled: true,
  keeps: (rows: Float64Array, row: number) =>
    rows[row + FRAME_WORD.session] === session() && rows[row + FRAME_WORD.profiled] === 1,
})

/** The timing of a session whose world keeps `time`, its own record by default (a view's). */
export function createWebgpuTimingState(
  stages?: typeof WEBGPU_STAGES,
  roots: () => number = () => 0,
  time: TimeRecord = createTimeRecord(),
): WebgpuTimingState {
  const profiler = createWebgpuProfiler(stages),
    bounds = profileRows(time, () => state.timeSession)
  const state: WebgpuTimingState = {
    gpuTiming: undefined,
    cadence: undefined,
    forced: createCadence([time.drawStill]),
    outside: undefined,
    timeline: undefined,
    unfollowTime: undefined,
    timeSession: 0,
    mainFrame: -1,
    clock: time.clock,
    mainImage: time.clock.images,
    mainAtMs: imageAtMs(time.clock),
    round: 0,
    frameRound: Number.NaN,
    lastGpuPassMs: null,
    lastGpuFrameMs: null,
    lastGpuHostGapMs: null,
    lastGpuIdleMs: null,
    lastSubmitMs: null,
    logFrame: undefined,
    lastQueueSubmitMs: 0,
    answers: createAnswers(),
    profiler,
    publishedSteps: profiler.openWindow(bounds, true),
    hostSteps: profiler.openWindow(bounds, true),
    // Read live, never a count kept beside the roots.
    worldCounts: {
      get roots() {
        return roots()
      },
      rootsUploaded: 0,
    },
    encodeCounts: noEncodeCounts(),
    rowFilled: false,
    fileRows: 0,
    marks: noMarks(),
    lastCpuLogMs: 0,
    lastCpuLogFrame: -1,
    cpuSample: undefined,
    transparentEncodeMs: 0,
    transparentPrepareMs: 0,
    transparentDrawMs: 0,
    transparentSpanUploadBytes: 0,
    frameEncoder: undefined,
    frameSelection: undefined,
  }
  return state
}
