// The plays of one scenario, merged: per segment, the median of the plays' medians and how far the
// plays spread (stable or not), and whether they drew the same images — the same situation, frame
// for frame, gives the same pixels, so a difference between two versions is theirs.
import { readFileSync } from 'node:fs'
import { decodePng } from '../../../packages/sdk-node/src/image/png.mts'
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import type { BenchPlay } from '../runs/play.ts'
import type { SlowSegment } from './slowPlays.ts'
import { spread, STABLE_SPREAD } from './summary.ts'
import { voidOf } from './voidPairs.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'

const pixels = (path: string) => decodePng(readFileSync(path)).rgba

/** The plays' numbers of one segment, by name. */
function mergeSegment(plays: readonly BenchPlay[], name: string) {
  const of = plays.map((play) => play.segments.find((segment) => segment.name === name)!)
  const medians = of.map((segment) => segment.numbers.gpuMs?.median ?? Number.NaN)
  const gpu = spread(medians)
  const relative = gpu && gpu.n > 1 ? (gpu.max - gpu.min) / gpu.median : null
  const images = of.map((segment) => segment.image?.path)
  const first = images[0] ? pixels(images[0]) : null
  // A pair with an image taken while programs compiled is void, never compared.
  const sameImages = images.slice(1).map((path, at) => {
    const why = voidOf(of[0].captures?.[0], of[at + 1].captures?.[0])
    if (why) return { void: why }
    const other = first && path ? pixels(path) : null
    return first && other?.length === first.length
      ? compareImages(first, other, { alpha: false })
      : null
  })
  /** The plays' medians of one of a segment's numbers. */
  const across = (
    key:
      | 'gpuMs'
      | 'computeMs'
      | 'renderMs'
      | 'cpuMs'
      | 'wallMs'
      | 'loopMs'
      | 'engineGpuMs'
      | 'engineGpuIdleMs'
      | 'engineCpuMs',
  ) => spread(of.map((segment) => segment.numbers[key]?.median ?? Number.NaN))
  const mid = of[middle(medians)]
  return {
    name,
    measured: of[0].measured,
    /** A still view, its captures held to one another, never to a reference: none for a run file
     *  older than it. */
    stand: of[0].stand ?? false,
    plays: of.length,
    gpuMs: gpu,
    spread: relative,
    stable: relative !== null && relative <= STABLE_SPREAD,
    engineGpuMs: across('engineGpuMs'),
    /** The device's idle before each image the engine sampled, at most: `null` where no play's
     *  engine published one (no `timestamp-query`, no image sampled with the one before it). */
    engineGpuIdleMs: across('engineGpuIdleMs'),
    /** The plays' medians of their passes' booked times added (`passTotals`): the union's rival,
     *  which a span no pass's work holds does not move. */
    sumMs: spread(of.map((segment) => segment.passTotals?.bookedMs ?? Number.NaN)),
    /** The passes the union left out in the middle play, by label and reason. */
    dropped: mid.dropped,
    computeMs: across('computeMs'),
    renderMs: across('renderMs'),
    cpuMs: across('cpuMs'),
    wallMs: across('wallMs'),
    loopMs: across('loopMs'),
    engineCpuMs: across('engineCpuMs'),
    worstGpuMs: maxOf(of.map((segment) => segment.numbers.worstGpuMs)),
    worstCpuMs: maxOf(of.map((segment) => segment.numbers.worstCpuMs)),
    hitchFrames: of.map((segment) => segment.numbers.hitchFrames),
    /** The first play's hitches, each with what it made and sent. */
    hitches: of[0].numbers.hitches,
    heldFrom: of.map((segment) => segment.numbers.heldFrom),
    /** Each play's frames held empty, by answer: a segment with any is flagged, its times not to
     *  be read. */
    heldEmpty: of.map((segment) => segment.numbers.heldEmpty),
    /** Each play's programs asked during the segment, by label in the order asked. */
    programsAsked: of.map((segment) => segment.numbers.programsAsked),
    drawn: of.map((segment) => `${segment.numbers.drawn}/${segment.numbers.frames}`),
    /** Each play's drawn frames not read whole, by why (`notWholeCounts`): left out of its times,
     *  none for a play of a run file older than the count. */
    notWhole: of.map((segment) => segment.numbers.notWhole),
    /** The middle play's passes and commands: the play whose time is the median. */
    passes: mid.passes,
    benchPasses: mid.benchPasses,
    /** The middle play's frame against its passes' booked times and own spans. */
    passTotals: mid.passTotals,
    /** The most each watched engine counter reached in any play's segment. */
    counterMax: Object.fromEntries(
      [...new Set(of.flatMap((s) => Object.keys(s.numbers.counterMax)))].map((key) => [
        key,
        maxOf(of.map((s) => s.numbers.counterMax[key] ?? 0)),
      ]),
    ) as Record<string, number>,
    /** The middle play's frame time over all its frames: median, p95, dispersion. */
    frame: mid.numbers.gpuMs,
    /** The GPU idle between passes in the middle play's frame, ms. */
    idleMs: mid.numbers.idleMs,
    /** Every doubt any play raised, told once. */
    doubts: [...new Set(of.flatMap((segment) => segment.doubts))],
    counts: mid.counts,
    images,
    /** The first play's captures along a path (a parity path), each under its image's number. */
    shots: of[0].shots ?? [],
    /** Each play's captures, under their camera's name (`shotName`): what a truth judges. */
    captures: of.map((segment) => segment.captures),
    /** The cameras whose truth the engine refused, each named failure once a play. */
    refused: of.flatMap((segment) => segment.refused ?? []),
    /** The formats of the engine's temporal textures as the middle play's segment left them. */
    taaFormats: mid.taaFormats ?? {},
    /** The quality, render scale and internal sizes the middle play's segment ran at as the page
     *  resolved them (`resolvedRun`, `../runs/benchQuality.ts`). */
    resolved: mid.resolved,
    sameImages,
    /** What the middle play drew at the segment's end (`../ghost/census.ts`): a frame time is
     *  never read without it. */
    census: mid.census,
    refusals: mid.refusals,
  }
}

/** The index of the median of `values`. */
const middle = (values: readonly number[]) =>
  values
    .map((value, i) => [Number.isFinite(value) ? value : Infinity, i])
    .sort((a, b) => a[0] - b[0])[(values.length - 1) >> 1][1]

/** The report of `plays` of one scenario: the first play's settings, every segment merged, the
 *  profiled play's CPU (the last, when one was profiled). */
export function mergePlays(
  plays: readonly BenchPlay[],
  slowness: { replayed: SlowSegment[]; slow: SlowSegment[] } = { replayed: [], slow: [] },
) {
  const [first] = plays
  const profiled = [...plays].reverse().find((play) => play.cpu)
  return {
    bench: first.bench,
    plays: plays.length,
    gpuBusy: plays.map((play) => play.gpuBusy),
    readySeconds: spread(plays.map((play) => play.readySeconds)),
    calibration: spread(plays.map((play) => play.calibration.median)),
    gbPerSecond: spread(plays.map((play) => play.calibration.gbPerSecond)),
    machine: first.machine,
    segments: first.segments.map((segment) => mergeSegment(plays, segment.name)),
    cpu: profiled?.cpu ?? null,
    cpuAreas: profiled?.cpuAreas ?? null,
    cpuSteps: profiled?.cpuSteps ?? null,
    engine: first.engine,
    errors: plays.flatMap((play) => play.errors),
    /** The plays that ran a segment slow and were played again; those still slow in the end. */
    ...slowness,
  }
}

export type BenchReport = ReturnType<typeof mergePlays>
