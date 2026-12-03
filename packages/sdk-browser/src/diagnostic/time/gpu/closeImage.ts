import {
  createReadbackRing,
  ReadbackRefused,
  type ReadbackRing,
} from '../../../gpu/core/readbackRing.ts'
import { reportUncaught } from '../../../session/thrown.ts'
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
 * unless the timer gave the ring back meanwhile (`failed`). `state.reading` is held once every read is done.
 */
export function timingReadbacks(state: TimingState, bytes: number) {
  const label = 'Trillion3D timestamp readback'
  const ring: ReadbackRing<TimedRead> = createReadbackRing<TimedRead>(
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
          .catch((error) => failed(state, ring, image, error))
          .catch((error) => reportUncaught("A timed image's failed read failed again", error))
        state.reading = state.reading.then(() => done)
      },
    },
    (mapped, _staging, image) => emitImage(state, mapped, image),
  )
  return ring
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
  // The work between the images is told to the session's timeline, its gaps no image's.
  let idleBetweenMs: number | null = null,
    idleSpans = 0
  if (state.between) state.timeline.between(spans)
  else {
    idleBetweenMs = state.timeline.read(frame, span, round)
    idleSpans = state.timeline.spans
  }
  state.tally.invalidSamples += sample.pairs.invalid
  state.tally.unwrittenPairs += sample.pairs.unwritten
  state.emit({ ...image.metadata, frame, round, readerOnly, ...sample, idleBetweenMs, idleSpans })
  state.tally.completedSamples++
  settle(state, round)
}

/** A read of `ring` that failed: the failed sample emitted, by the device's own words when it
 *  refused the mapping — which also disables the timing —, unless the timer gave `ring` back
 *  meanwhile (`destroyTimingResources`: disposed, or the ring of the work outside the images let
 *  go as its last reader closed): a read its ring's `destroy` cut short is no sample of anyone's,
 *  nor a refusal of the device, and lands nowhere. */
function failed(
  state: TimingState,
  ring: ReadbackRing<TimedRead>,
  image: TimedRead,
  error: unknown,
) {
  if (readbacksOf(state, image.readerOnly) !== ring) return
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
