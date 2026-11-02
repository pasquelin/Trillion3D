import {
  nanosecondsToMs,
  type FrameMsReason,
  type GpuTimingSample,
  type PlacedPassTiming,
  type TimingPairs,
} from './types.ts'
import type { TimingPart } from './encoder.ts'
import type { ImageSpan } from './timeline.ts'
import type { Stale } from './slotMemory.ts'
import { coveredMs, envelope, placePasses, setOwnShares, type TimedPass } from './spans.ts'

export function createSampleEmitter(onSample: (sample: GpuTimingSample) => void) {
  return (sample: GpuTimingSample) => {
    try {
      onSample({ source: 'timestamp-query', ...sample })
    } catch {
      /* Diagnostic observers do not control timing. */
    }
  }
}

/** The sample of an image whose timing failed: every duration null, the reason named. One shape
 *  for the two ways it fails, so a field added to the sample cannot reach one and miss the other.
 *  `round` is the one the image opened in (`TimingState.round`). */
export const failedSample = (frame: number, error: string, round = frame): GpuTimingSample => ({
  frame,
  round,
  totalMs: null,
  frameMs: null,
  frameMsReason: 'failed',
  pairs: { valid: 0, unwritten: 0, invalid: 0 },
  submittedMs: null,
  hostGapMs: null,
  idleBetweenMs: null,
  passes: [],
  error,
})

/** The sample of a round of the work outside the images admitted that submitted no encoder
 *  (`./outside.ts`): 0 ms, no pass, no readback — that work's time is per round sampled, never per
 *  round that had some. */
export const emptySample = (round: number): GpuTimingSample => ({
  frame: round,
  round,
  totalMs: 0,
  frameMs: 0,
  frameMsReason: null,
  pairs: { valid: 0, unwritten: 0, invalid: 0 },
  submittedMs: 0,
  hostGapMs: null,
  idleBetweenMs: null,
  passes: [],
})

export function timingEntries(parts: Iterable<TimingPart>) {
  const entries: TimingEntry[] = []
  // The queue's order: the parts as the image submitted them, each one's passes as encoded. A part never finished timed nothing.
  for (const part of [...parts].sort((a, b) => a.order - b.order)) {
    if (!part.resolved) continue
    for (let i = 0; i < part.names.length; i++)
      entries.push({ slot: part.at[i], name: part.names[i], part: part.order })
  }
  return entries
}

export type TimingEntry = { slot: number; name: string; part: number }

/** Each submission's passes and span, in the order they were submitted. */
const submissionsOf = (submissionSpans: SubmissionSpans) =>
  [...submissionSpans]
    .sort((a, b) => a[0] - b[0])
    .map(([part, span]) => ({
      part,
      passes: span.passes,
      spanMs: nanosecondsToMs(Number(span.endNs - span.beginNs)),
    }))

/**
 * Reconstruct one image from device timestamp pairs without counting host gaps as GPU work. A
 * pass's pair is `unwritten` when neither timestamp is this image's (zero, or the value its slot
 * held at the last read: the driver skipped the pass), `invalid` when only one is, or the end
 * precedes the beginning, and valid otherwise. The span is the earliest beginning to the latest end
 * of the valid pairs alone: passes without one add nothing to it and never void it, and it is null
 * only for an image with no valid pair at all. A pass whose pair is invalid may lie outside it, so the span is then a lower
 * bound, and the `span` returned for the idle to the next image (whole or none) is null. `spans`
 * are its submissions' on the device's clock. With `grid`, the sample's `gridNs` is the grid its
 * timestamps lie on (`placePasses`), 0 otherwise.
 */
export function summarizeTimestamps(
  entries: TimingEntry[],
  values: BigUint64Array,
  stale: Stale,
  grid = false,
) {
  const pairs: TimingPairs = { valid: 0, unwritten: 0, invalid: 0 }
  // The enclosing span of the image, and of each submission inside it, come from these same
  // timestamps: the earliest beginning to the latest end. Passes the device overlaps are covered
  // once, which a sum of durations cannot claim.
  const submissionSpans: SubmissionSpans = new Map()
  const timed: TimedPass[] = []
  const passes = readPasses(entries, values, stale, { pairs, submissionSpans, timed })
  setOwnShares(timed)
  const total = passes.some((pass) => pass.gpuMs === null)
    ? null
    : passes.reduce((sum, pass) => sum + pass.gpuMs!, 0)
  const spans = [...submissionSpans.values()],
    image = envelope(spans),
    frameMsReason: FrameMsReason | null = image ? null : 'no-valid-pair',
    frameMs = image && nanosecondsToMs(Number(image.endNs - image.beginNs))
  const gridNs = image ? placePasses(timed, image.beginNs, grid) : 0
  const submissions = submissionsOf(submissionSpans)
  // A submission is one contiguous GPU execution, so the image's GPU time is what the submission
  // spans cover — not `frameMs`, which also holds the host time between two submissions. Two
  // submissions the device overlaps cover their overlap once: never a sum of the spans, which would
  // pass `frameMs` and leave a negative host gap.
  const submittedMs = image && coveredMs(spans)
  const hostGapMs = frameMs === null || submittedMs === null ? null : frameMs - submittedMs
  // The image's two ends on the device timeline, whole or none: a pass whose pair cannot be read may be the last, and the idle to the
  // next image would count the untimed rest (#1451). A skipped pass ran nothing: the passes that ran hold
  // the image's two ends.
  const span = pairs.invalid > 0 ? null : image
  return {
    sample: {
      totalMs: total,
      frameMs,
      frameMsReason,
      pairs,
      submittedMs,
      hostGapMs,
      submissions,
      passes,
      gridNs,
    },
    span,
    spans,
  }
}

type SubmissionSpans = Map<number, ImageSpan & { passes: number }>

/** Each entry's pass read from its pair: counted in `pairs`, a valid one widening its
 *  submission's span and listed in `timed`. */
function readPasses(
  entries: TimingEntry[],
  values: BigUint64Array,
  stale: Stale,
  into: {
    pairs: TimingPairs
    submissionSpans: SubmissionSpans
    timed: TimedPass[]
  },
): PlacedPassTiming[] {
  const { pairs, submissionSpans, timed } = into
  /** Whether the timestamp at `slot` is this image's: new to its slot, and a device clock never
   *  reads zero. It records the timestamp in the slot memory: ask once per slot, `stale` first. */
  const wrote = (slot: number, value: bigint) => !stale(slot, value) && value !== 0n
  return entries.map((entry) => {
    const begin = values[entry.slot],
      end = values[entry.slot + 1],
      // Both asked, never one short-circuited: the memory takes both.
      wroteBegin = wrote(entry.slot, begin),
      wroteEnd = wrote(entry.slot + 1, end)
    // An empty pass the driver skipped wrote nothing, and ran nothing: it has no time of its own,
    // and leaves the image's span as the passes that ran made it.
    if (!wroteBegin && !wroteEnd) {
      pairs.unwritten++
      return { name: entry.name, gpuMs: null, reason: 'unwritten-timestamps' }
    }
    if (!wroteBegin || !wroteEnd || end < begin) {
      pairs.invalid++
      return {
        name: entry.name,
        gpuMs: null,
        reason: 'invalid-timestamps',
        beginNs: begin.toString(),
        endNs: end.toString(),
      }
    }
    pairs.valid++
    const span = submissionSpans.get(entry.part)
    if (!span) submissionSpans.set(entry.part, { beginNs: begin, endNs: end, passes: 1 })
    else {
      if (begin < span.beginNs) span.beginNs = begin
      if (end > span.endNs) span.endNs = end
      span.passes++
    }
    // `ownMs` is set by `setOwnShares`, the place on the image's timeline by `placePasses`.
    const pass = {
      name: entry.name,
      gpuMs: nanosecondsToMs(Number(end - begin)),
      ownMs: 0,
      beginMs: 0,
      endMs: 0,
    }
    timed.push({ pass, begin, end })
    return pass
  })
}
