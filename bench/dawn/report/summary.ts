// The numbers of a segment of a bench play, from its frames: the frame's GPU time on the bench's
// timer and on the engine's, the CPU, the hitches, the passes by their GPU time and the commands
// per frame.
import { quantileOf, summaryOf } from '../../../packages/math/src/scalar/quantile.ts'
import { countBy } from '../../../packages/math/src/sequence/counts.ts'
import {
  gpuPassBlockOf,
  gpuPassStageOf,
  passOwnMs,
} from '../../../packages/sdk-browser/src/diagnostic/time/stage/mapping.ts'
import { MATERIAL_SHADING_PASS_PREFIX } from '../../../packages/sdk-browser/src/diagnostic/time/stage/passLabels.ts'
import { COUNTS, type Counts } from '../capture/captureGpu.ts'
import type { FrameRecord } from '../capture/frames.ts'
import { WATCHED } from '../page/watched.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'

/** Plays agreeing within this relative spread of their medians make a stable segment. */
export const STABLE_SPREAD = 0.03

/** Median, 95th percentile, lowest and highest of `values` (`summary`), and how dispersed they are:
 *  `iqr`, the span of the middle half by the nearest rank, and `std`; or `null` for none. */
export function spread(values: readonly number[]) {
  const finite = values.filter(Number.isFinite)
  const found = summaryOf(finite)
  if (!found) return null
  const { p50: median, p95, min, max, mean: average, n } = found
  return {
    median,
    p95,
    min,
    max,
    mean: average,
    n,
    iqr: quantileOf(finite, 0.75)! - quantileOf(finite, 0.25)!,
    std: Math.sqrt(finite.reduce((sum, v) => sum + (v - average) ** 2, 0) / n),
  }
}
export type Spread = NonNullable<ReturnType<typeof spread>>

/** A pass's label without the numbers that tell its batches apart: `pagedShadow.raster 12` → `pagedShadow.raster *`.
 *  The shading of a material class (`gpuTimingDetail`) ends with the class's key, which tells the
 *  classes apart, not batches: it stays, one row a class. */
export const passKey = (name: string) =>
  (name.startsWith(MATERIAL_SHADING_PASS_PREFIX) ? name : name.replace(/ \d+$/, ' *')).replace(
    /^Trillion3D /,
    '',
  )

/** The engine's timing samples of `frames`, each once: a sample is read again until the next, the
 *  last frame's kept, whose idle holds the corrections of the work between the images timed after
 *  it was read. */
function samplesOf(frames: readonly FrameRecord[]) {
  const seen = new Map<number, NonNullable<FrameRecord['sample']>>()
  for (const { sample } of frames) if (sample) seen.set(sample.frame, sample)
  return [...seen.values()]
}

/** A sampled image's GPU time on the engine's timer: its passes' own times, an overlap once. */
const sampleTotal = (sample: NonNullable<FrameRecord['sample']>) =>
  sample.passes.reduce((sum, pass) => sum + (passOwnMs(pass) ?? 0), 0)

/** Each pass's own GPU time per image the engine's timer sampled, its stage and its share. */
export function passTimes(frames: readonly FrameRecord[]) {
  const samples = samplesOf(frames)
  const byPass = new Map<string, number[]>()
  const kinds = new Map<string, { stage: string; block: string }>()
  const totals: number[] = []
  for (const sample of samples) {
    const sums = new Map<string, number>()
    let total = 0
    for (const pass of sample.passes) {
      const ms = passOwnMs(pass)
      if (ms === null || ms === undefined) continue
      const key = passKey(pass.name)
      if (!kinds.has(key))
        kinds.set(key, {
          // A label the engine does not declare stands apart, never inside a stage or a block.
          stage: gpuPassStageOf(pass.name) ?? 'unnamed',
          block: gpuPassBlockOf(pass.name) ?? 'unnamed',
        })
      sums.set(key, (sums.get(key) ?? 0) + ms)
      total += ms
    }
    totals.push(total)
    for (const [key, ms] of sums) {
      const all = byPass.get(key) ?? []
      all.push(ms)
      byPass.set(key, all)
    }
  }
  const image = spread(totals)?.median ?? 0
  const passes = [...byPass].map(([name, ms]) => {
    // A pass absent from a sample took no time in it.
    const all = [...ms, ...Array(samples.length - ms.length).fill(0)]
    const time = spread(all)!
    return { name, ...kinds.get(name)!, ...time, share: image ? time.median / image : 0 }
  })
  passes.sort((a, b) => b.median - a.median)
  const stages = new Map<string, number>()
  for (const pass of passes) stages.set(pass.stage, (stages.get(pass.stage) ?? 0) + pass.median)
  return {
    samples: samples.length,
    passes,
    stages: [...stages]
      .map(([stage, median]) => ({ stage, median }))
      .sort((a, b) => b.median - a.median),
  }
}

/** The median of each count over `frames`, those that drew an image. */
export function countsPerFrame(frames: readonly FrameRecord[]) {
  const drawn = frames.filter((frame) => frame.drawn)
  return Object.fromEntries(
    COUNTS.map((key) => [key, spread(drawn.map((frame) => frame.counts[key]))?.median ?? 0]),
  ) as Counts
}

/** A frame's own GPU time in passes of `kind`. */
const kindMs = (frame: FrameRecord, kind: 'compute' | 'render') =>
  frame.gpu!.passes.reduce((sum, pass) => sum + (pass.kind === kind ? pass.ms : 0), 0)

/** The drawn frames of `drawn` whose union is not their GPU time (`FrameGpu.notWhole`), by why:
 *  `capacity` those of more passes than the bench's timer has room for, `engine` those holding a
 *  pass the engine timed whose timestamps the bench could not read, `half` by pass (`passKey`)
 *  those where it wrote one timestamp of its two. */
function notWholeCounts(drawn: readonly FrameRecord[]) {
  const half = new Map<string, number>()
  let capacity = 0,
    engine = 0
  for (const { gpu } of drawn) {
    const why = gpu?.notWhole
    if (!why) continue
    if (why.cause === 'capacity') capacity++
    else if (why.cause === 'engine') engine++
    else countBy(half, passKey(why.pass), 1)
  }
  return { capacity, engine, half: Object.fromEntries(half) }
}
export type NotWholeFrames = ReturnType<typeof notWholeCounts>

/** The drawn frames of `frames` whose window lasted twice `wall`, the median of the drawn ones',
 *  each by its rank with what it made or sent — a pipeline compiled, memory made, bytes uploaded —
 *  that the other frames did not. */
function hitchesOf(frames: readonly FrameRecord[], wall: number) {
  return frames.flatMap((frame, i) =>
    frame.drawn && frame.wallMs > 2 * wall
      ? [
          {
            frame: i,
            wallMs: frame.wallMs,
            cpuMs: frame.cpuMs,
            gpuMs: frame.gpu?.unionMs ?? null,
            pipelinesMade: frame.counts.pipelinesMade,
            buffersMade: frame.counts.buffersMade,
            bufferBytesMade: frame.counts.bufferBytesMade,
            texturesMade: frame.counts.texturesMade,
            writtenBytes: frame.counts.writtenBytes,
            submits: frame.counts.submits,
          },
        ]
      : [],
  )
}

/** One segment's frame numbers. GPU: the union of every pass on the bench's timer, over the frames
 *  read whole. CPU: the main thread's busy time over each frame's window. A hitch: a frame whose
 *  window lasted twice the segment's median (`hitchesOf`). */
export function roundNumbers(frames: readonly FrameRecord[]) {
  const drawn = frames.filter((frame) => frame.drawn)
  const complete = drawn.filter((frame) => frame.gpu?.notWhole === null)
  const gpu = complete.map((frame) => frame.gpu!.unionMs)
  const samples = samplesOf(drawn)
  const wallMs = spread(drawn.map((frame) => frame.wallMs))
  const hitches = hitchesOf(frames, wallMs?.median ?? Infinity)
  const lastDrawn = frames.findLastIndex((frame) => frame.drawn)
  return {
    frames: frames.length,
    drawn: drawn.length,
    /** The drawn frames not read whole, by why (`notWholeCounts`): left out of `gpuMs` and of
     *  the times split from it, and counted, never silently. */
    notWhole: notWholeCounts(drawn),
    gpuMs: spread(gpu),
    /** The frame's GPU time split by the kind of pass: compute shaders, and drawing. */
    computeMs: spread(complete.map((frame) => kindMs(frame, 'compute'))),
    renderMs: spread(complete.map((frame) => kindMs(frame, 'render'))),
    idleMs: spread(complete.map((frame) => frame.gpu!.gapMs)),
    /** The most each watched counter reached over the segment's images. */
    counterMax: Object.fromEntries(
      WATCHED.flatMap((key) => {
        const seen = drawn.flatMap((frame) => (key in frame.counters ? [frame.counters[key]] : []))
        return seen.length ? [[key, maxOf(seen)]] : []
      }),
    ) as Record<string, number>,
    cpuMs: spread(drawn.map((frame) => frame.cpuMs)),
    wallMs,
    loopMs: spread(drawn.map((frame) => frame.loopMs)),
    engineGpuMs: spread(samples.map(sampleTotal)),
    /** The device's idle before each image the engine sampled, at most (`EngineSample.idleMs`):
     *  `null` where the engine published none, never 0. */
    engineGpuIdleMs: spread(samples.map((sample) => sample.idleMs ?? Number.NaN)),
    engineFrameGpuMs: spread(drawn.map((frame) => frame.engineGpuMs ?? NaN)),
    engineCpuMs: spread(drawn.map((frame) => frame.engineCpuMs ?? NaN)),
    worstGpuMs: Math.max(0, maxOf(gpu)),
    worstCpuMs: Math.max(0, maxOf(drawn.map((frame) => frame.cpuMs).filter(Number.isFinite))),
    hitchFrames: hitches.map((hitch) => hitch.frame),
    hitches,
    /** The frame after which the segment drew nothing more — a still image held — or null. */
    heldFrom: lastDrawn < frames.length - 1 ? lastDrawn + 1 : null,
    /** The frames held empty, by the answer each was held on (`FrameRecord.heldOn`): a segment
     *  with any is no timing to read. */
    heldEmpty: heldEmptyOf(frames),
    /** The labels of the programs the engine asked during the segment, in the order asked. */
    programsAsked: frames.flatMap((frame) => frame.programs),
  }
}

export type RoundNumbers = ReturnType<typeof roundNumbers>

/** The frames of `frames` held empty, counted by the answer each was held on. */
function heldEmptyOf(frames: readonly FrameRecord[]) {
  const byAnswer = new Map<string, number>()
  for (const { heldOn } of frames) if (heldOn !== null) countBy(byAnswer, heldOn, 1)
  return Object.fromEntries(byAnswer)
}
