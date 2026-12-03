// Each pass's GPU time per frame on the bench's own timer, every pass of every frame read whole
// (the engine timed none of it, no pass wrote half its pair), by label: the time booked to it apart
// from its wait, its own span and the passes it ran beside, whether its timer can be trusted — over
// every drawn frame —, and what it encoded (workgroups, invocations, vertices, bytes).
import { gpuPassStageOf } from '../../../packages/sdk-browser/src/diagnostic/time/stage/mapping.ts'
import { countBy, entryOf } from '../../../packages/math/src/sequence/counts.ts'
import type { FrameRecord } from '../capture/frames.ts'
import type { DropReason, PassWork } from '../capture/frameGpu.ts'
import { emptyWork } from './passWorkHooks.ts'
import { overlapsOf } from './passSpans.ts'
import { passKey, spread } from '../report/summary.ts'

/** The stage a bench-timed pass belongs to, by its label: the engine's declaration, else
 *  `unlabelled` — a pass the engine declares nowhere. */
const stageOfLabel = (label: string) => gpuPassStageOf(label) ?? 'unlabelled'

const WORK_KEYS = Object.keys(emptyWork()) as (keyof PassWork)[]
/** The passes a row names as overlapping it, the most shared first. */
const OVERLAPS_SHOWN = 3

/** The frames whose every pass the bench timed: drawn, and read whole (`FrameGpu.notWhole`). */
const timedFrames = (frames: readonly FrameRecord[]) =>
  frames.filter((frame) => frame.drawn && frame.gpu?.notWhole === null)

/** How a pass's timer read, in frames: lost (direct work, no pair of timestamps of the frame),
 *  empty (a true zero), unknown (indirect work alone, no pair: no size, or a lost timer). */
export type TimerCounts = Record<'lost' | 'empty' | 'unknown', number>

/** By pass (`passKey`), how its timer read over every drawn frame the bench's timer read, whole or
 *  not: a frame left out of the times (`timedFrames`) still says which timer it lost. */
export function timerStates(frames: readonly FrameRecord[]) {
  const by = new Map<string, TimerCounts>()
  for (const { drawn, gpu } of frames) {
    if (!drawn || !gpu) continue
    for (const { label, state } of gpu.passes) {
      const counts = entryOf(by, passKey(label), () => ({ lost: 0, empty: 0, unknown: 0 }))
      if (state !== 'ok') counts[state]++
    }
  }
  return by
}

/** A pass's numbers, by frame of the frames read whole. */
type Column = {
  time: Record<'work' | 'wait' | 'span' | 'shared', number[]>
  /** By the name of each other pass its span met, the length they shared, every frame added. */
  met: Map<string, number>
  encoded: Record<keyof PassWork, number[]>
}

/** By pass, its batches as one (`passKey`), its numbers by frame of `timed`, and what it is. */
function columnsOf(timed: readonly FrameRecord[]) {
  const by = new Map<string, Column>()
  const kinds = new Map<string, { kind: string; stage: string; label: string }>()
  const zeros = () => Array<number>(timed.length).fill(0)
  timed.forEach((frame, at) => {
    const { passes } = frame.gpu!
    const names = passes.map((pass) => passKey(pass.label))
    passes.forEach((pass, k) => {
      const name = names[k]
      if (!kinds.has(name))
        kinds.set(name, { kind: pass.kind, stage: stageOfLabel(pass.label), label: pass.label })
      let c = by.get(name)
      if (!c) {
        const encoded = Object.fromEntries(WORK_KEYS.map((key) => [key, zeros()]))
        by.set(
          name,
          (c = {
            time: { work: zeros(), wait: zeros(), span: zeros(), shared: zeros() },
            met: new Map(),
            encoded: encoded as Column['encoded'],
          }),
        )
      }
      c.time.work[at] += pass.ms
      c.time.wait[at] += pass.gapMs
      for (const key of WORK_KEYS) c.encoded[key][at] += pass.work?.[key] ?? 0
    })
    // A pass's batches as one: its span is the time any of them ran, a stretch two share counted once.
    for (const [name, { spanMs, sharedMs, withMs }] of overlapsOf(passes, names)) {
      const c = by.get(name)!
      c.time.span[at] = spanMs
      c.time.shared[at] = sharedMs
      for (const [other, ms] of withMs) countBy(c.met, other, ms)
    }
  })
  return { by, kinds }
}

/** A pass's batches as one (`passKey`), its frames' numbers, by frame of those read whole; how its
 *  timer read over every drawn frame (`timerStates`). */
export function benchPasses(frames: readonly FrameRecord[]) {
  const timed = timedFrames(frames)
  const states = timerStates(frames)
  const { by, kinds } = columnsOf(timed)
  const frame = spread(timed.map((record) => record.gpu!.unionMs))?.median ?? 0
  return [...by]
    .map(([name, c]) => {
      const time = spread(c.time.work)!
      const wait = spread(c.time.wait)!
      const span = spread(c.time.span)!
      const { lost, empty, unknown } = states.get(name)!
      return {
        name,
        ...kinds.get(name)!,
        ...time,
        share: frame ? time.median / frame : 0,
        /** The GPU's idle before the pass, per frame: it waits, it does not work. */
        waitMs: wait.median,
        waitP95: wait.p95,
        /** The pass's own span, its begin to its end by its own timestamps (its batches', the time
         *  any of them ran), whatever ran beside it, per frame: the median, and the mean (beside the
         *  booked `mean`). The booked numbers (`median`, `mean`, ...) are the span less what passes
         *  encoded before it covered. */
        spanMs: span.median,
        spanMeanMs: span.mean,
        /** The part of its span other passes also ran in, the mean per frame. */
        sharedMs: spread(c.time.shared)!.mean,
        /** The other passes its span met, each with the time they shared, the mean per frame. */
        overlaps: [...c.met]
          .map(([other, ms]) => ({ name: other, ms: ms / timed.length }))
          .sort((a, b) => b.ms - a.ms)
          .slice(0, OVERLAPS_SHOWN),
        /** Runs whose timer the driver lost (work encoded, no pair of timestamps); that encoded no
         *  work (`empty`: a true zero); with only indirect work and no pair (`unknown`): over every
         *  drawn frame read, whole or not (`timerStates`). */
        lost,
        empty,
        unknown,
        doubtful: lost > 0 || unknown > 0,
        /** What the pass encodes per frame, the mean — a pass that runs on some frames only is not zero. */
        encoded: Object.fromEntries(
          WORK_KEYS.map((key) => [key, spread(c.encoded[key])?.mean ?? 0]),
        ) as PassWork,
      }
    })
    .sort((a, b) => b.median - a.median)
}
export type BenchPass = ReturnType<typeof benchPasses>[number]

/** A segment's frame against its passes, the median per frame: `frameMs` the GPU's busy time (the
 *  union of the spans), `bookedMs` the booked times added (never more than the frame: a stretch
 *  where a pass ran in an idle a pass encoded earlier left before the last end is booked to none —
 *  `unbookedMs`), `spanMs` the own spans added (more than the frame where passes overlap —
 *  `overlapMs`). Null without a timed frame. */
export function passTotals(frames: readonly FrameRecord[]) {
  const sums = timedFrames(frames).map(({ gpu }) => {
    const frame = gpu!.unionMs
    const booked = gpu!.passes.reduce((sum, pass) => sum + pass.ms, 0)
    const span = gpu!.passes.reduce((sum, pass) => sum + pass.spanMs, 0)
    return { frame, booked, span }
  })
  if (!sums.length) return null
  const median = (of: (sum: (typeof sums)[number]) => number) => spread(sums.map(of))!.median
  return {
    frameMs: median((s) => s.frame),
    bookedMs: median((s) => s.booked),
    unbookedMs: median((s) => s.frame - s.booked),
    spanMs: median((s) => s.span),
    overlapMs: median((s) => s.span - s.frame),
  }
}

/** The passes the union left out over the timed frames of `frames`, by label (`passKey`) and
 *  reason, each with the frames it missed, the most first: a pass whose slot held no stamp of its
 *  frame, that encoded nothing or whose timer was lost (`readPasses`). */
export function droppedPasses(frames: readonly FrameRecord[]) {
  const by = new Map<string, { label: string; reason: DropReason; frames: number }>()
  for (const { gpu } of timedFrames(frames))
    for (const { label, dropped } of gpu!.passes) {
      if (!dropped) continue
      const key = passKey(label)
      entryOf(by, `${dropped} ${key}`, () => ({ label: key, reason: dropped, frames: 0 })).frames++
    }
  return [...by.values()].sort((a, b) => b.frames - a.frames)
}
