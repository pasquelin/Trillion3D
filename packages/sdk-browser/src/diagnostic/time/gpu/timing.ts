import { joined } from '../../../../../sdk-core/src/runtime/joined.ts'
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
import { cpuNow } from '../stopwatch.ts'

/** What the timer counted since the device opened (`GpuTimerStats`). */
function timingStats(state: TimingState) {
  const { tally } = state
  return {
    supported: state.enabled && !state.disposed,
    reason: state.disposed ? 'disposed' : state.enabled ? null : 'timestamp-query-unavailable',
    sampleEveryFrames: state.every(),
    sampledFrames: tally.sampledFrames,
    completedSamples: tally.completedSamples,
    droppedSamples: tally.droppedSamples,
    invalidSamples: tally.invalidSamples,
    unwrittenPairs: tally.unwrittenPairs,
    skippedFrames: { ...state.skippedFrames },
    pending: readsInFlight(state),
    maxPending: READBACKS,
    // The timer's resources are made at the first sampled image: before, the capacity it will be made with.
    queryCount:
      state.resources?.capacity ?? (state.enabled && !state.disposed ? QUERY_SET_SIZE : 0),
  }
}

export function createGpuTiming(device: GPUDevice, options: TimingOptions) {
  const state = createTimingState(device, options)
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
    /** The queue took `encoder`, a part of the active image: the image has reached the queue —
     *  at its first, now on the CPU clock (`TimedRead.submittedAt`). */
    markSubmitted(encoder: GPUCommandEncoder) {
      const image = state.active
      if (!image?.parts.has(encoder)) return
      if (!image.taken) image.tag.submittedAt = cpuNow()
      image.taken = true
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
    stats: () => timingStats(state),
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
