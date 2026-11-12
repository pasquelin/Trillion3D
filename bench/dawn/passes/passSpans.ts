// A frame's timestamps read into passes: each pass's span, its own share (its span less what a pass
// submitted before it already covered), and the idle gap the GPU left before it — the wait, apart
// from the work. A pass the driver wrote no timestamp for is `lost`, never confused with one that
// ran in no time (`empty`): a lost timer says nothing of its pass. A pass that encoded nothing, or
// whose stamps lie outside the frame's window, is dropped from the union and said (`dropped`): the
// driver writes no stamp for a pass without a call, and the slot keeps what an earlier frame left.

import type { PassWork } from './passWorkHooks.ts'
import { coveredLength } from '../../../packages/math/src/sequence/span.ts'
import { quantileOf } from '../../../packages/math/src/scalar/quantile.ts'

/** What a pass's timestamps say. `ok`: a span. `empty`: stamps of no length, or none and no work
 *  encoded (the driver writes no timestamp for a pass that dispatched nothing): a real zero.
 *  `unknown`: no stamps and only indirect work, which may have been of no size. `lost`: no stamps
 *  and direct work encoded: a lost timer, its pass's time unknown. */
type PassState = 'ok' | 'empty' | 'unknown' | 'lost'
/** Why a pass is left out of the union. `no-work`: it encoded no draw, dispatch or attachment, so
 *  its stamps, if any, are a past frame's. `outside-window`: it encoded work, but its stamps lie
 *  far from the frame's other passes. */
export type DropReason = 'no-work' | 'outside-window'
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
  /** Why the union does not hold the pass; none when it does. */
  dropped: DropReason | null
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
/** How far from the middle of the frame's passes a pass's stamps may lie, ms: no frame the bench
 *  times lasts so long, and a slot a past frame left lies seconds away. */
export const WINDOW_MS = 500

/** Whether a pass encoded something the GPU runs: a draw, a dispatch, an indirect call, or an
 *  attachment it stores (a clear is work). */
const hasWork = (work: PassWork) => work.calls > 0 || work.indirect > 0 || work.attachBytes > 0

/** The median begin of the passes that encoded work and were stamped, ms: the frame's own time,
 *  whatever a stale slot holds; 0 for none. */
function frameMiddle(stamps: ArrayLike<bigint>, passes: readonly ({ at: number } & PassWork)[]) {
  const begins = passes
    .filter((pass) => hasWork(pass) && stamps[pass.at] > 0n)
    .map((pass) => Number(stamps[pass.at]) / 1e6)
  return quantileOf(begins, 0.5) ?? 0
}

/** Why a stamped pass is left out of the union: it encoded no work, or its stamps lie farther than
 *  `WINDOW_MS` from the frame's `middle`; `null` where the union holds it. */
function dropOf(work: PassWork, begin: number, end: number, middle: number): DropReason | null {
  if (!hasWork(work)) return 'no-work'
  const far = Math.abs(begin - middle) > WINDOW_MS || Math.abs(end - middle) > WINDOW_MS
  return far ? 'outside-window' : null
}

/** The length a set of stretches covers, a stretch two hold counted once. */
const coveredMs = (stretches: readonly (readonly [from: number, to: number])[]) =>
  coveredLength(
    stretches,
    ([from]) => from,
    ([, to]) => to,
    0,
  )

/** The passes `stamps` (ns, two per pass, in encoding order) time. Pure: the same stamps give the
 *  same passes. A pass's own share is its span less what the passes before it in that order already
 *  covered — the engine's own rule (`packages/sdk-browser/src/diagnostic/time/gpu/sample.ts`), so the bench's
 *  shares and the engine's agree: an overlapped GPU runs passes together, and the earlier one keeps
 *  the time. A pass that encoded no work, or whose stamps lie outside the frame's window, is left
 *  out of the union, of no share and no span, and says why (`dropped`). */
export function readPasses(
  stamps: ArrayLike<bigint>,
  passes: readonly ({ label: string; kind: TimedPass['kind']; at: number } & PassWork)[],
  complete: boolean,
): FrameGpu {
  const spans: [number, number][] = []
  const middle = frameMiddle(stamps, passes)
  let covered = -Infinity,
    first = Infinity
  const read = passes.map(({ label, kind, at, ...work }): TimedPass => {
    const { calls, indirect } = work
    const begin = Number(stamps[at]) / 1e6,
      end = Number(stamps[at + 1]) / 1e6
    const none = { label, kind, ms: 0, spanMs: 0, gapMs: 0, beginMs: Number.NaN, work }
    // A pass the driver skipped writes no timestamp: zero, or an end before its beginning.
    if (!(stamps[at] > 0n && end >= begin)) {
      const state = calls ? ('lost' as const) : indirect ? ('unknown' as const) : ('empty' as const)
      return { ...none, state, dropped: hasWork(work) ? null : 'no-work' }
    }
    const dropped = dropOf(work, begin, end, middle)
    if (dropped) return { ...none, state: 'empty', dropped }
    first = Math.min(first, begin)
    const gapMs = Number.isFinite(covered) ? Math.max(0, begin - covered) : 0
    const ms = Math.max(0, end - Math.max(begin, covered))
    spans.push([begin, end])
    covered = Math.max(covered, end)
    const state = end - begin < EMPTY_MS ? ('empty' as const) : ('ok' as const)
    return { label, kind, ms, spanMs: end - begin, gapMs, beginMs: begin, state, dropped, work }
  })
  for (const pass of read)
    pass.beginMs = Number.isNaN(pass.beginMs) ? pass.beginMs : pass.beginMs - first
  const unionMs = coveredMs(spans)
  const windowMs = spans.length ? covered - first : 0
  return { passes: read, unionMs, gapMs: Math.max(0, windowMs - unionMs), windowMs, complete }
}

/** What a frame's passes share, by their own timestamps, the passes of one `key` (a pass's batches,
 *  `passKey`) as one: by key, `spanMs` the time any of its passes ran (its own span), `sharedMs` the
 *  part of it passes of another key also ran in, `withMs` each other key with the time they shared,
 *  a stretch counted once however many ran in it. A pass with no timestamp or of no length shares
 *  nothing and is left out. Pure: the booking (`readPasses`) keeps the time of a shared stretch for
 *  the pass encoded first; this says who else ran in it. One sweep in the order the passes began,
 *  each set against the passes still running: a frame's passes mostly run one after another. */
export function overlapsOf(
  passes: readonly Pick<TimedPass, 'beginMs' | 'spanMs'>[],
  keys: readonly string[],
) {
  const endOf = (i: number) => passes[i].beginMs + passes[i].spanMs
  type Stretch = [from: number, to: number]
  /** By key, the stretches its passes ran; and, for a key that met another, by that key. */
  const own = new Map<string, Stretch[]>()
  const met = new Map<string, Map<string, Stretch[]>>()
  const add = <K>(map: Map<K, Stretch[]>, key: K, stretch: Stretch) => {
    const all = map.get(key)
    if (all) all.push(stretch)
    else map.set(key, [stretch])
  }
  const meet = (key: string, other: string, stretch: Stretch) => {
    let byOther = met.get(key)
    if (!byOther) met.set(key, (byOther = new Map()))
    add(byOther, other, stretch)
  }
  let running: number[] = []
  const began = passes.flatMap(({ beginMs }, i) => (Number.isFinite(beginMs) ? [i] : []))
  for (const i of began.sort((a, b) => passes[a].beginMs - passes[b].beginMs)) {
    const begin = passes[i].beginMs
    if (!(endOf(i) > begin)) continue
    running = running.filter((j) => endOf(j) > begin)
    // Each pass still running began no later: they share from this one's begin.
    for (const j of running) {
      if (keys[j] === keys[i]) continue
      const stretch: Stretch = [begin, Math.min(endOf(i), endOf(j))]
      meet(keys[i], keys[j], stretch)
      meet(keys[j], keys[i], stretch)
    }
    running.push(i)
    add(own, keys[i], [begin, endOf(i)])
  }
  return new Map(
    [...own].map(([key, spans]) => {
      const byOther = met.get(key)
      return [
        key,
        {
          spanMs: coveredMs(spans),
          sharedMs: byOther ? coveredMs([...byOther.values()].flat()) : 0,
          withMs: byOther
            ? [...byOther].map(([other, shared]) => [other, coveredMs(shared)] as const)
            : [],
        },
      ] as const
    }),
  )
}
