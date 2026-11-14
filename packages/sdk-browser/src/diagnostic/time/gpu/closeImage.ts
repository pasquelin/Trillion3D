import { createReadbackRing, ReadbackRefused } from '../../../gpu/core/readbackRing.ts'
import { reportUncaught } from '../../events/thrown.ts'
import { failedSample, summarizeTimestamps, timingEntries } from './sample.ts'
import { READBACKS, type TimedRead } from './encoder.ts'
import { readbacksOf, setLast, settle, type TimingState } from './timingState.ts'

/** Closes the image: `encoder` is its last submission, and every part resolved so far is read,
 *  whichever submitted last; the image is given up unread when it timed nothing or outgrew the
 *  timer. */
export function closeTimedImage(
  state: TimingState,
  encoder: GPUCommandEncoder,
  metadata: Record<string, unknown>,
) {
  const image = state.active
  if (!image?.parts.has(encoder)) return
  state.active = undefined
  image.closed = true
  const entries = timingEntries(image.parts.values())
  const readbacks = readbacksOf(state, image.tag.readerOnly)
  // An image that outgrew the timer is not timed whole: none of it is read (`requestGrowth`,
  // `MAX_QUERIES`). One that timed nothing costs no cadence: the next image is asked for its time,
  // so a frame time is never lost to the interval.
  if (image.overflowed || !entries.length) {
    if (image.overflowed) {
      state.skippedFrames.overflow++
      state.tally.droppedSamples++
    }
    setLast(state, image.tag.readerOnly, -Infinity)
    settle(state, image.tag.round)
    readbacks?.dropped(image.read)
    return
  }
  Object.assign(image.tag, { entries, used: image.cursor * 8, metadata })
  readbacks?.submitted(image.read)
}

/**
 * The ring an image's timestamps come back through (`../../../gpu/core/readbackRing.ts`): `READBACKS`
 * buffers of `bytes`, each read in place once mapped and its sample emitted; a read that fails —
 * its mapping refused, or its summary — emits the failed sample instead, and a refused mapping also disables the timing,
 * unless the timing was disposed meanwhile. `state.reading` is held once every read is done.
 */
export function timingReadbacks(state: TimingState, bytes: number) {
  const label = 'Trillion3D timestamp readback'
  return createReadbackRing<TimedRead>(
    state.device,
    {
      label,
      bytes,
      count: READBACKS,
      eager: true,
      // Only the range the image wrote is mapped.
      used: (image) => image.used,
      chain(read, image) {
        // A flush settles whatever one image's read did: its read never rejects, a throw of the
        // failure's own path surfaced apart, once, as an error of the page.
        const done = read()
          .catch((error) => failed(state, image, error))
          .catch((error) => reportUncaught("A timed image's failed read failed again", error))
        state.reading = state.reading.then(() => done)
      },
    },
    (mapped, _staging, image) => emitImage(state, mapped, image),
  )
}

/** One image's timestamps, mapped, summarised and emitted. */
function emitImage(state: TimingState, mapped: ArrayBuffer, image: TimedRead) {
  const { frame, round, readerOnly, used, entries } = image
  // Only the timestamps the image wrote are read: the range mapped.
  const values = new BigUint64Array(mapped, 0, used / 8)
  state.slots.ensure(values.length)
  const { sample, span, spans } = summarizeTimestamps(
    entries,
    values,
    state.slots.read(frame),
    state.grid(),
  )
  // The work between the images is told to the session's timeline, its gaps no image's. A gap
  // before an image queued behind the one before is the device's own work beyond the timed spans
  // (`untimedMs`, `Timeline.chained`), as the timeline reads it then: the work outside the images
  // in it, whether a reader times it or not — the device ran it for the image all the same —, the
  // views drawn beside the main image out of it, counted with the image (`Timeline.own`).
  let idleBetweenMs: number | null = null,
    idleSpans = 0,
    untimedMs: number | null = null
  if (state.between) state.timeline.between(spans, state.outside)
  else {
    idleBetweenMs = state.timeline.read(frame, span, round, image.submittedAt)
    idleSpans = state.timeline.spans
    if (state.timeline.chained) untimedMs = state.timeline.own
  }
  state.tally.invalidSamples += sample.pairs.invalid
  state.tally.unwrittenPairs += sample.pairs.unwritten
  state.emit({
    ...image.metadata,
    frame,
    round,
    readerOnly,
    ...sample,
    idleBetweenMs,
    idleSpans,
    untimedMs,
  })
  state.tally.completedSamples++
  settle(state, round)
}

/** A read that failed: the failed sample emitted, by the device's own words when it refused the
 *  mapping — which also disables the timing —, unless disposed. */
function failed(state: TimingState, image: TimedRead, error: unknown) {
  if (state.disposed) return
  // Only a device that refuses to map the buffer loses the timer: an image whose summary failed is a failed sample, and the next is timed as any.
  if (error instanceof ReadbackRefused) state.enabled = false
  const why = String(error instanceof ReadbackRefused ? error.cause : error)
  state.emit({
    ...image.metadata,
    ...failedSample(image.frame, why, image.round),
    readerOnly: image.readerOnly,
  })
  state.tally.completedSamples++
  settle(state, image.round)
}
