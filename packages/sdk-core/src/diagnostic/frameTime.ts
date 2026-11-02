import { HELD_FRAME_VERDICTS, type FrameVerdict } from '../contracts/metrics.ts'
import { countBy } from '../../../math/src/sequence/counts.ts'
import { rateOf, stuttersOf, summarize } from './frameStatistics.ts'

/**
 * A time over a window, ms: `n` values, their mean, median and 95th percentile (nearest rank, the
 * lower middle value of an even count: `summaryOf`), the highest, and `boundMs`, how far each value
 * may stand from the truth by the clock that read it (the timer's quantum or the CPU clock's
 * resolution, once per difference it sums). `null` where no value was measured, never 0.
 */
export interface TimeStat {
  readonly n: number
  readonly mean: number
  readonly p50: number
  readonly p95: number
  readonly max: number
  readonly boundMs: number
}

/** THE statistic of a time (`TimeStat`) of every reader of the frame's time — the time handle,
 *  the stats module, the CPU step windows —: `summarize`'s, `null` for no value. */
export function timeStat(values: readonly number[], boundMs: number): TimeStat | null {
  const found = summarize(values)
  return (
    found && {
      n: values.length,
      mean: found.mean,
      p50: found.p50,
      p95: found.p95,
      max: found.max,
      boundMs,
    }
  )
}

/** `value` when it is a finite number, `null` otherwise: unmeasured. */
export const finiteOrNull = (value: number | null | undefined) =>
  value !== null && value !== undefined && Number.isFinite(value) ? value : null

/** What set an image's interval: the `gpu` or the `cpu`, busy past the refreshes before its last;
 *  `pacing`, neither (one refresh, the display's own rate, or work neither clock times: the
 *  compositor, the page, a frame cap). */
export type FrameBound = 'gpu' | 'cpu' | 'pacing'

/** An image's interval, explained (`explainFrame`). */
export interface FrameExplained {
  /** Whole display refreshes the image stayed on screen: its interval over the refresh, rounded,
   *  at least 1; `null` without either. */
  readonly refreshes: number | null
  /** What set the refreshes; `null` for an image not drawn, or when the times measured cannot
   *  tell (one of the two processors unmeasured and the other inside the refreshes). With the
   *  refreshes unknown, what passes one refresh. */
  readonly bound: FrameBound | null
  /** The interval less the busier processor, ms: the time spent waiting for a refresh. The CPU and
   *  GPU run overlapped, so only the larger of the two counts; never their sum. Negative when the
   *  GPU work of the image ran past its interval, over the next one's. */
  readonly waitMs: number | null
  /** The time the bound processor must give up for the image to land one refresh sooner, ms:
   *  its time less the refreshes before its last; `null` at one refresh, or when the bound is no
   *  processor. */
  readonly toNextRefreshMs: number | null
}

/** What `explainFrame` reads of an image, ms, `null` unmeasured. */
interface FrameTimes {
  readonly intervalMs: number | null
  readonly refreshMs: number | null
  readonly cpuMs: number | null
  readonly gpuMs: number | null
  readonly held: boolean
}

/** Whole refreshes in `intervalMs`, at least 1; `null` without either. */
function refreshesOf(intervalMs: number | null, refreshMs: number | null) {
  const interval = finiteOrNull(intervalMs),
    refresh = finiteOrNull(refreshMs)
  return interval !== null && refresh !== null && refresh > 0
    ? Math.max(1, Math.round(interval / refresh))
    : null
}

/** `intervalMs` less the busier of `cpuMs` and `gpuMs` (run overlapped, never added); `null`
 *  without the interval or either time. */
function waitOf(intervalMs: number | null, cpuMs: number | null, gpuMs: number | null) {
  const interval = finiteOrNull(intervalMs),
    busy = Math.max(finiteOrNull(cpuMs) ?? -Infinity, finiteOrNull(gpuMs) ?? -Infinity)
  return interval !== null && busy > -Infinity ? interval - busy : null
}

/** The processor whose time passes `floorMs`, the GPU first on a tie; `null` when neither does, or
 *  when one is unmeasured and the other does not (it might). */
function boundOver(cpu: number | null, gpu: number | null, floorMs: number): FrameBound | null {
  if (gpu !== null && gpu > floorMs && (cpu === null || gpu >= cpu)) return 'gpu'
  if (cpu !== null && cpu > floorMs && (gpu === null || cpu > gpu)) return 'cpu'
  return cpu !== null && gpu !== null ? 'pacing' : null
}

/** What held `refreshes` refreshes of `refreshMs` (`boundOver`) and what it must give up for one
 *  fewer. With the refreshes unknown (no interval measured yet), the floor is one refresh, the
 *  budget: a processor past it bounds the frame all the same, and the saving is unknown. */
function boundOf(
  refreshes: number | null,
  refreshMs: number | null,
  cpuMs: number | null,
  gpuMs: number | null,
) {
  const refresh = finiteOrNull(refreshMs)
  if (refresh === null) return { bound: null, toNextRefreshMs: null }
  if (refreshes === 1) return { bound: 'pacing' as const, toNextRefreshMs: null }
  const floorMs = refreshes === null ? refresh : (refreshes - 1) * refresh,
    cpu = finiteOrNull(cpuMs),
    gpu = finiteOrNull(gpuMs)
  const bound = boundOver(cpu, gpu, floorMs)
  const busy = bound === 'gpu' ? gpu : bound === 'cpu' ? cpu : null
  return {
    bound,
    toNextRefreshMs: busy === null || refreshes === null ? null : busy - floorMs,
  }
}

/**
 * An image's interval decomposed: `intervalMs` = `refreshes` × `refreshMs` on the display's grid;
 * the busier processor (`cpuMs` or `gpuMs`, run overlapped, never added) sets them when it passes
 * the refreshes before its last (`bound`), and `toNextRefreshMs` is what it must give up for one
 * fewer; `waitMs` is the interval it leaves. A GPU of 16.93 ms on a 8.33 ms refresh takes 3
 * refreshes (25 ms, 40 i/s): 0.26 ms less lands it in 2 (60 i/s). An image not drawn (`held`) is
 * bound by nothing.
 */
export function explainFrame(times: FrameTimes): FrameExplained {
  const { intervalMs, refreshMs, cpuMs, gpuMs } = times
  const refreshes = refreshesOf(intervalMs, refreshMs)
  if (times.held) return { refreshes, bound: null, waitMs: null, toNextRefreshMs: null }
  return {
    refreshes,
    waitMs: waitOf(intervalMs, cpuMs, gpuMs),
    ...boundOf(refreshes, refreshMs, cpuMs, gpuMs),
  }
}

/** The share of drawn images at each refresh count, ascending; none without a counted image. */
function refreshShares(images: readonly WindowImage[]) {
  const counts = new Map<number, number>()
  let counted = 0
  for (const { verdict, refreshes } of images) {
    if (HELD_FRAME_VERDICTS.has(verdict) || refreshes === null) continue
    countBy(counts, refreshes, 1)
    counted++
  }
  return [...counts]
    .sort(([a], [b]) => a - b)
    .map(([refreshes, count]) => ({ refreshes, share: count / counted }))
}

/** The window of images, the frame's interval explained (`TimeWindow.frame`). */
export interface FrameWindow extends FrameExplained {
  /** The drawn images' intervals, ms: their mean, median and 95th percentile, as said. */
  readonly intervalMs: TimeStat | null
  /** The mean interval less the busier processor's mean, ms: the frame, the CPU and the GPU said
   *  by one statistic add up (`intervalMs.mean` = the larger of the two means + `waitMs`). */
  readonly waitMs: number | null
  /** Images a second: 1000 over the mean interval, never over its median. */
  readonly rate: number | null
  /** The frame's main-thread time (`FrameMetrics.cpuFrameMs`). */
  readonly cpuMs: TimeStat | null
  /** Frames that drew no image (a held verdict), left out of the intervals. */
  readonly held: number
  /** Images a second one refresh sooner: what `toNextRefreshMs` buys; `null` with it. */
  readonly rateAtNextRefresh: number | null
  /** The share of drawn images at each refresh count: a mean rate between two counts is a mix. */
  readonly shares: readonly { readonly refreshes: number; readonly share: number }[]
  /** Intervals past 50 ms and twice the median (`stuttersOf`). */
  readonly stutters: number | null
}

/** An image of the window as `explainWindow` counts it: its verdict and its refreshes. */
type WindowImage = Pick<TimeImage, 'verdict' | 'refreshes'>

/** What `explainWindow` reads: each image of the window, the drawn ones' intervals, and the CPU
 *  and GPU times the window measured. */
interface WindowTimes {
  readonly images: readonly WindowImage[]
  readonly intervals: readonly number[]
  readonly refreshMs: number | null
  readonly cpuMs: TimeStat | null
  readonly gpuMs: TimeStat | null
  /** The bound of each interval: the CPU clock's resolution (a difference of two reads on its
   *  grid errs by less than one step). */
  readonly intervalBoundMs: number
}

/**
 * The window's interval explained: the rate and the wait from the mean interval against the mean
 * CPU and GPU times, so the three add up; the refreshes of the median interval (a count: the mean
 * of a mix of 2 and 3 is neither), and the bound and saving of `explainFrame` there; the shares
 * from each image's own refreshes. A mean of 45 i/s beside a 25 ms median is a mix of images at 2
 * and 3 refreshes (`shares`): neither number is the other's inverse.
 */
export function explainWindow(times: WindowTimes): FrameWindow {
  const intervalMs = timeStat(times.intervals, times.intervalBoundMs)
  const cpu = times.cpuMs?.mean ?? null,
    gpu = times.gpuMs?.mean ?? null
  const refreshes = refreshesOf(intervalMs?.p50 ?? null, times.refreshMs)
  const { bound, toNextRefreshMs } = boundOf(refreshes, times.refreshMs, cpu, gpu)
  return {
    refreshes,
    bound,
    toNextRefreshMs,
    waitMs: waitOf(intervalMs?.mean ?? null, cpu, gpu),
    intervalMs,
    rate: intervalMs && rateOf(intervalMs.mean),
    cpuMs: times.cpuMs,
    held: times.images.filter(({ verdict }) => HELD_FRAME_VERDICTS.has(verdict)).length,
    rateAtNextRefresh:
      toNextRefreshMs === null ? null : rateOf((refreshes! - 1) * times.refreshMs!),
    shares: refreshShares(times.images),
    stutters: intervalMs && stuttersOf(times.intervals, intervalMs.p50),
  }
}

/** The stage of a pass no declaration names (`GpuTimeWindow.stages`). */
export const UNCLASSIFIED = 'unclassified'

/** A stage's time over the window: its passes' own shares summed per image, and each of its
 *  passes', by label. */
export type GpuStageTime = TimeStat & { readonly passes: Readonly<Record<string, TimeStat>> }

/** The GPU's time over the window (`TimeWindow.gpu`). */
export interface GpuTimeWindow {
  /** The time the main image's submissions cover (`FrameMetrics.gpuFrameMs`). */
  readonly frame: TimeStat | null
  /** The time of the work submitted outside the images, per round sampled (a main frame each):
   *  a round with none reads 0, so the mean is per frame. Its two empty compute passes that carry
   *  each encoder's timestamps are inside it. */
  readonly outside: TimeStat | null
  /** The device's idle before a main image, at most (`FrameMetrics.gpuIdleMs`): the gap from the
   *  image before, less the work the session timed in it (its work outside the images, its views
   *  beside the main one); work nobody timed may have run in it — another session on the device,
   *  the queue's writes and copies, an image or a round not sampled —, and counts as idle. ± one
   *  quantum on what is measured, and one more per span taken off. */
  readonly idleAtMost: TimeStat | null
  /** Each stage of the main images and, under `outside`, of the work outside them: its own
   *  shares summed per image, and its passes; `unclassified` for labels no declaration names. A
   *  stage an image ran with a pass unmeasured leaves that image out. */
  readonly stages: Readonly<Record<string, GpuStageTime>>
  /** Each view drawn beside the main one, by its role and its index among the views of that
   *  role (`pageView 0`, `planarReflection 0`): its images' GPU time, ± one quantum per
   *  submission. */
  readonly views: Readonly<Record<string, TimeStat>>
  /** The main images the timer opened for a sample over the window's frames, and the samples
   *  given up unread — those images', counted from the frame before the first (from the first
   *  itself when the record no longer holds it, or a reader's first read), and the rounds of the
   *  work outside the images given up —; `null` across two sessions. */
  readonly sampledFrames: number | null
  readonly droppedSamples: number | null
}

/** One frame of the window, its main image explained: ms, `null` unmeasured. */
export interface TimeImage extends FrameExplained {
  /** The main image's number in its session (`frame` of `gpuPassMs`). */
  readonly frame: number
  /** What became of it (`FrameMetrics.frameVerdict`): a held verdict drew none. */
  readonly verdict: FrameVerdict
  /** The time it stayed on screen: to the next frame's rAF timestamp, which a read waits for. */
  readonly intervalMs: number | null
  readonly cpuMs: number | null
  /** Its GPU time, and the work submitted outside the images during its frame; `null` untimed. */
  readonly gpuMs: number | null
  readonly outsideMs: number | null
}

/** What `world.diagnostic.time` reads (`TimeHandle.read`): the frames since the last read. */
export interface TimeWindow {
  /** The record's own numbers of the frames read, across sessions; `null` for none. */
  readonly frames: { readonly from: number; readonly to: number } | null
  /** The GPU timer's grid, ns: 100000 where the browser rounds timestamps to 100 µs; `null`
   *  before a timestamp pair came back. */
  readonly quantumNs: number | null
  /** The CPU clock's resolution, ms: 0.005 cross-origin isolated, 0.1 otherwise. */
  readonly cpuClockMs: number
  /** The display's refresh, ms, at the last frame; `null` before it is known. */
  readonly refreshMs: number | null
  readonly frame: FrameWindow
  /** Each frame's main image, the last 512 of the window, oldest first: the frame last filed
   *  waits for the next read, which brings its interval, and so does a frame of any session whose
   *  GPU samples are still in flight, with every frame after it — each frame is read once, its
   *  times whole. */
  readonly images: readonly TimeImage[]
  /** Each CPU stage's bounds summed per drawn image (`world.cpuSteps`), and `diagnostic`: the
   *  instrument's own main-thread time per frame (filing the rows and samples, the reads), ± one
   *  clock step per difference a frame summed, the most of the window's. */
  readonly cpu: Readonly<Record<string, TimeStat>>
  readonly gpu: GpuTimeWindow
}

/** What a reader of `world.diagnostic.time` asks: `every`, the images between two GPU samples
 *  (1, the default, times every image; the timer samples at the smallest asked). */
export interface TimeOptions {
  readonly every?: number
}

/** A reader of the frame's time (`world.diagnostic.time.open()`): `read` the frames since it
 *  opened or last read whose GPU samples have all landed (`null` once closed), the others left for
 *  a later read; `flush` resolves once every sample in flight has landed, so a read after it holds
 *  every frame but the last; `close` it. */
export interface TimeHandle {
  read(): TimeWindow | null
  flush(): Promise<void>
  close(): void
}
