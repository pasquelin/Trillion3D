// A frame's timestamps read into passes: each pass's span, its own share (its span less what a pass
// submitted before it already covered), and the idle gap the GPU left before it — the wait, apart
// from the work. A slot holds a stamp of its frame only above its window's floor, the greatest stamp
// the window read back before (`passTimer.ts`): the timer reuses its windows, and the driver writes
// no stamp for a pass without a call, so a slot the frame did not write keeps what an earlier frame
// left there, two frames back as well as seconds. A pass with no stamp of its frame is left out of
// the union and says why (`dropped`): a lost timer (`lost`) where it encoded work, never confused
// with a pass that ran in no time (`empty`).

import type { PassWork } from './passWorkHooks.ts'
import { coveredLength } from '../../../packages/math/src/sequence/span.ts'
import { appendTo, entryOf } from '../../../packages/math/src/sequence/counts.ts'

/** What a pass's timestamps say. `ok`: a span. `empty`: stamps of no length, or no pair of its
 *  frame and nothing encoded (the driver writes no timestamp for a pass that dispatched nothing): a
 *  real zero. `unknown`: no pair of its frame (no stamp, or one of the two) and only indirect work,
 *  which may have been of no size. `lost`: no pair of its frame and a draw, a dispatch or a stored
 *  attachment encoded: a lost timer, its pass's time unknown. */
type PassState = 'ok' | 'empty' | 'unknown' | 'lost'
/** Why a pass is left out of the union: its slot holds no stamp of its frame. `no-work`: it encoded
 *  nothing, a real zero. `no-stamp`: it encoded work, its timer lost (`lost`, `unknown`). */
export type DropReason = 'no-work' | 'no-stamp'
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
/** Why a frame's union is not its GPU time (`passTimer.ts`): the engine timed one of its passes
 *  with its own timestamps (`engine`), or a pass that encoded direct work wrote one timestamp of
 *  its two (`half`, its label): it ran, its time unknown, the union no more than a lower bound. */
export type NotWhole = { cause: 'engine' } | { cause: 'half'; pass: string }

/** A frame's passes, the union of their spans, the idle between them, and the window they lie in;
 *  `notWhole` why its union is not the frame's GPU time, `null` when it is: such a frame is left
 *  out of the segment's times, and counted (`roundNumbers`). */
export type FrameGpu = {
  passes: TimedPass[]
  unionMs: number
  gapMs: number
  windowMs: number
  notWhole: NotWhole | null
}

/** A span of fewer ms than this is empty: Dawn's timestamps tick at 1 ns, a real pass takes more. */
const EMPTY_MS = 0.0005

/** A key's meetings with the other keys, made at its first (`overlapsOf`). */
const newMeetings = () => new Map<string, [from: number, to: number][]>()

/** A pass whose slot holds no stamp of its frame, left out of the union, of no share and no span:
 *  a lost timer where it encoded a draw, a dispatch or an attachment to store (a clear is work),
 *  unknown where it encoded only indirect work, a real zero where it encoded nothing. */
function unstamped(label: string, kind: TimedPass['kind'], work: PassWork): TimedPass {
  const { calls, indirect, attachBytes } = work
  const state = calls || attachBytes ? 'lost' : indirect ? 'unknown' : 'empty'
  const dropped = state === 'empty' ? 'no-work' : 'no-stamp'
  return { label, kind, ms: 0, spanMs: 0, gapMs: 0, beginMs: Number.NaN, state, dropped, work }
}

/** The length a set of stretches covers, a stretch two hold counted once. */
const coveredMs = (stretches: readonly (readonly [from: number, to: number])[]) =>
  coveredLength(
    stretches,
    ([from]) => from,
    ([, to]) => to,
    0,
  )

/** The passes `stamps` (ns, two per pass, in encoding order) time, a stamp at or below `floor` (ns)
 *  an earlier frame's. Pure: the same stamps give the same passes. A pass's own share is its span
 *  less what the passes before it in that order already covered — the engine's own rule
 *  (`packages/sdk-browser/src/diagnostic/time/gpu/sample.ts`), so the bench's shares and the
 *  engine's agree: an overlapped GPU runs passes together, and the earlier one keeps the time. A
 *  pass whose slot holds no stamp of its frame — none, one at or below `floor`, or an end before
 *  its begin — is left out of the union and says why (`unstamped`). */
export function readPasses(
  stamps: ArrayLike<bigint>,
  passes: readonly ({ label: string; kind: TimedPass['kind']; at: number } & PassWork)[],
  notWhole: NotWhole | null,
  floor = 0n,
): FrameGpu {
  const spans: [number, number][] = []
  let covered = -Infinity,
    first = Infinity
  const read = passes.map(({ label, kind, at, ...work }): TimedPass => {
    if (!(stamps[at] > floor && stamps[at + 1] >= stamps[at])) return unstamped(label, kind, work)
    const begin = Number(stamps[at]) / 1e6,
      end = Number(stamps[at + 1]) / 1e6
    first = Math.min(first, begin)
    const gapMs = Number.isFinite(covered) ? Math.max(0, begin - covered) : 0
    const ms = Math.max(0, end - Math.max(begin, covered))
    spans.push([begin, end])
    covered = Math.max(covered, end)
    const state = end - begin < EMPTY_MS ? ('empty' as const) : ('ok' as const)
    return {
      label,
      kind,
      ms,
      spanMs: end - begin,
      gapMs,
      beginMs: begin,
      state,
      dropped: null,
      work,
    }
  })
  for (const pass of read)
    pass.beginMs = Number.isNaN(pass.beginMs) ? pass.beginMs : pass.beginMs - first
  const unionMs = coveredMs(spans)
  const windowMs = spans.length ? covered - first : 0
  return { passes: read, unionMs, gapMs: Math.max(0, windowMs - unionMs), windowMs, notWhole }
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
  const meet = (key: string, other: string, stretch: Stretch) =>
    appendTo(entryOf(met, key, newMeetings), other, stretch)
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
    appendTo(own, keys[i], [begin, endOf(i)])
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
