// A frame's timestamps read into passes: each pass's span, its own share (its span less what a pass
// submitted before it already covered), and the idle gap the GPU left before it — the wait, apart
// from the work. A pass the driver wrote no timestamp for is `lost`, never confused with one that
// ran in no time (`empty`): a lost timer says nothing of its pass.

import type { PassWork } from './passWorkHooks.ts'
import { coveredLength } from '../../../packages/math/src/sequence/span.ts'

/** What a pass's timestamps say. `ok`: a span. `empty`: stamps of no length, or none and no work
 *  encoded (the driver writes no timestamp for a pass that dispatched nothing): a real zero.
 *  `unknown`: no stamps and only indirect work, which may have been of no size. `lost`: no stamps
 *  and direct work encoded: a lost timer, its pass's time unknown. */
type PassState = 'ok' | 'empty' | 'unknown' | 'lost'
/** One timed pass of a frame. `ms`: its own share of the frame's GPU time (the shares add up to
 *  the union). `spanMs`: its begin to its end. `gapMs`: the idle time between what ran before it and
 *  its begin — the GPU waiting for it. `beginMs`: its begin from the frame's first. */
export type TimedPass = {
  label: string
  kind: 'render' | 'compute'
  ms: number
  spanMs: number
  gapMs: number
  beginMs: number
  state: PassState
  /** What the pass encoded (`passWorkHooks.ts`). */
  work: PassWork
}
/** A frame's passes, the union of their spans, the idle between them, and the window they lie in;
 *  `complete` false when the engine timed one of them itself. */
export type FrameGpu = {
  passes: TimedPass[]
  unionMs: number
  gapMs: number
  windowMs: number
  complete: boolean
}

/** A span of fewer ms than this is empty: Dawn's timestamps tick at 1 ns, a real pass takes more. */
const EMPTY_MS = 0.0005

/** The passes `stamps` (ns, two per pass, in encoding order) time. Pure: the same stamps give the
 *  same passes. A pass's own share is its span less what the passes before it in that order already
 *  covered — the engine's own rule (`packages/sdk-browser/src/diagnostic/time/gpu/sample.ts`), so the bench's
 *  shares and the engine's agree: an overlapped GPU runs passes together, and the earlier one keeps
 *  the time. */
export function readPasses(
  stamps: ArrayLike<bigint>,
  passes: readonly ({ label: string; kind: TimedPass['kind']; at: number } & PassWork)[],
  complete: boolean,
): FrameGpu {
  const spans: [number, number][] = []
  let covered = -Infinity,
    first = Infinity
  const read = passes.map(({ label, kind, at, ...work }) => {
    const { calls, indirect } = work
    const begin = Number(stamps[at]) / 1e6,
      end = Number(stamps[at + 1]) / 1e6
    // A pass the driver skipped writes no timestamp: zero, or an end before its beginning.
    if (!(stamps[at] > 0n && end >= begin)) {
      const state = calls ? ('lost' as const) : indirect ? ('unknown' as const) : ('empty' as const)
      return { label, kind, ms: 0, spanMs: 0, gapMs: 0, beginMs: Number.NaN, state, work }
    }
    first = Math.min(first, begin)
    const gapMs = Number.isFinite(covered) ? Math.max(0, begin - covered) : 0
    const ms = Math.max(0, end - Math.max(begin, covered))
    spans.push([begin, end])
    covered = Math.max(covered, end)
    const state = end - begin < EMPTY_MS ? ('empty' as const) : ('ok' as const)
    return { label, kind, ms, spanMs: end - begin, gapMs, beginMs: begin, state, work }
  })
  for (const pass of read)
    pass.beginMs = Number.isNaN(pass.beginMs) ? pass.beginMs : pass.beginMs - first
  const unionMs = coveredLength(
    spans,
    ([begin]) => begin,
    ([, end]) => end,
    0,
  )
  const windowMs = spans.length ? covered - first : 0
  return { passes: read, unionMs, gapMs: Math.max(0, windowMs - unionMs), windowMs, complete }
}

/** What each of a frame's passes shares with the others, by its own timestamps: `sharedMs`, the
 *  part of its span another pass also ran in (overlaps counted once); `withMs`, by the index of
 *  each other pass its span meets, the length they share. A pass with no timestamp shares nothing.
 *  Pure: the booking (`readPasses`) keeps the time of a shared stretch for the pass encoded first;
 *  this says who else ran in it. */
export function overlapsOf(passes: readonly Pick<TimedPass, 'beginMs' | 'spanMs'>[]) {
  return passes.map(({ beginMs, spanMs }, i) => {
    const endMs = beginMs + spanMs,
      met: [number, number][] = [],
      withMs = new Map<number, number>()
    passes.forEach((other, j) => {
      const from = Math.max(beginMs, other.beginMs),
        to = Math.min(endMs, other.beginMs + other.spanMs)
      // NaN (a pass with no timestamp, either side) fails the comparison: nothing shared.
      if (j === i || !(to > from)) return
      met.push([from, to])
      withMs.set(j, to - from)
    })
    const sharedMs = coveredLength(
      met,
      ([from]) => from,
      ([, to]) => to,
      0,
    )
    return { sharedMs, withMs }
  })
}
