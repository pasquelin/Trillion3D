import { joined } from '../../../../../sdk-core/src/runtime/joined.ts'
import type { GpuTimerStats } from '../../../../../sdk-core/src/contracts/metrics.ts'
import { READBACKS } from './encoder.ts'
import { QUERY_SET_SIZE } from './querySetSize.ts'
import { createTimedEncoder, dropActive, readsInFlight } from './admission.ts'
import { closeTimedImage } from './closeImage.ts'
import {
  createTimingState,
  destroyTimingResources,
  oldestPending,
  type TimingOptions,
  type TimingState,
} from './timingState.ts'
import { NEVER } from './cadence.ts'

/** A record of the timer's counts with nothing read yet, every field laid at once. */
const noTimerStats = (): GpuTimerStats => ({
  supported: false,
  reason: null,
  sampleEveryFrames: 0,
  sampledFrames: 0,
  completedSamples: 0,
  droppedSamples: 0,
  invalidSamples: 0,
  unwrittenPairs: 0,
  skippedFrames: { unsupported: 0, interval: 0, busy: 0, disposed: 0, answering: 0, overflow: 0 },
  pending: 0,
  maxPending: READBACKS,
  queryCount: 0,
})

/** What the timer counted since the device opened (`GpuTimerStats`), written into `into` — the
 *  record the timer keeps, the same at each read, so a read makes none — and returned. */
function timingStats(state: TimingState, into: GpuTimerStats) {
  const { tally } = state
  into.supported = state.enabled && !state.disposed
  into.reason = state.disposed ? 'disposed' : state.enabled ? null : 'timestamp-query-unavailable'
  into.sampleEveryFrames = state.every()
  into.sampledFrames = tally.sampledFrames
  into.completedSamples = tally.completedSamples
  into.droppedSamples = tally.droppedSamples
  into.invalidSamples = tally.invalidSamples
  into.unwrittenPairs = tally.unwrittenPairs
  Object.assign(into.skippedFrames, state.skippedFrames)
  into.pending = readsInFlight(state)
  // The timer's resources are made at the first sampled image: before, the capacity it will be made with.
  into.queryCount =
    state.resources?.capacity ?? (state.enabled && !state.disposed ? QUERY_SET_SIZE : 0)
  return into
}

export function createGpuTiming(device: GPUDevice, options: TimingOptions) {
  const state = createTimingState(device, options)
  const stats = noTimerStats()
  const timing = joined({
    get supported() {
      return state.enabled && !state.disposed
    },
    isSampled(encoder: GPUCommandEncoder) {
      return !!state.active?.parts.has(encoder)
    },
    /** An encoder of image `frame` (`createTimedEncoder`). */
    createEncoder(frame: number, label?: string): GPUCommandEncoder {
      return createTimedEncoder(state, frame, label)
    },
    submitted(encoder: GPUCommandEncoder, metadata: Record<string, unknown>) {
      closeTimedImage(state, encoder, metadata)
    },
    /** The queue took `encoder`, a part of the active image: the image has reached the queue. */
    markSubmitted(encoder: GPUCommandEncoder) {
      if (state.active?.parts.has(encoder)) state.active.taken = true
    },
    /** Whether a part of the active image reached the queue. */
    hasSubmittedPart: () => !!state.active?.taken,
    /** A part of the active image the queue did not take: it times nothing, so the image closed with its other parts reads none of its timestamps. */
    unreachedPart(encoder: GPUCommandEncoder) {
      const part = state.active?.parts.get(encoder)
      if (part) part.resolved = false
    },
    cancelUnsubmitted: () => dropActive(state),
    /** The image opened for a submission that had nothing to submit: dropped without a trace, the cadence as it was. */
    cancelUnused: () => dropActive(state, true),
    /** A frame held on an answer still in flight (or a target not granted) drew nothing: counted among the frames not timed, with its cause
     *  — unless the timer is off, which `unsupported` and `disposed` already count, or no reader asks. */
    skippedAnswering() {
      if (state.enabled && !state.disposed && state.every() !== NEVER)
        state.skippedFrames.answering++
    },
    /** The oldest round whose sample is still in flight, `Infinity` with none. */
    oldestPending: () => oldestPending(state),
    async flush() {
      await state.reading
    },
    stats: () => timingStats(state, stats),
    /** The counts `stats` copies, read in place: what a frame's row takes with nothing made. */
    get tally(): Readonly<TimingState['tally']> {
      return state.tally
    },
    dispose() {
      state.disposed = true
      state.active = undefined
      destroyTimingResources(state)
    },
  })
  return timing
}

/** A GPU timer (`createGpuTiming`). */
export type GpuTiming = ReturnType<typeof createGpuTiming>
