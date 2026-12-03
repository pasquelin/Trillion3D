import { HELD_FRAME_VERDICTS, SHOWN_FRAME_VERDICTS } from '../contracts/metrics.ts'
import { countBy } from '../../../math/src/sequence/counts.ts'
import { rateOf, stuttersOf, summarize } from './frameStatistics.ts'
import { explainFrame, type FrameWindow, type TimeImage, type TimeStat } from './frameTime.ts'

// The statistics of the readers of the frame's time over a window (`TimeStat`, `explainWindow`):
// the readers' code, apart from an image's own explanation (`explainFrame`, `frameTime.ts`), which
// the public profile reads in the CDN core.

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

/** The window's images held (`FrameWindow.held`), shown (`FrameWindow.shown`), and the shown ones
 *  with a measured interval, which the shown rate counts: one pass, on read. */
function verdictCounts(images: readonly WindowImage[]) {
  let held = 0,
    shown = 0,
    shownTimed = 0
  for (const { verdict, intervalMs } of images) {
    if (HELD_FRAME_VERDICTS.has(verdict)) held++
    else if (SHOWN_FRAME_VERDICTS.has(verdict)) {
      shown++
      if (intervalMs !== null) shownTimed++
    }
  }
  return { held, shown, shownTimed }
}

/** An image of the window as `explainWindow` counts it: its verdict, its interval and its
 *  refreshes. */
type WindowImage = Pick<TimeImage, 'verdict' | 'intervalMs' | 'refreshes'>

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
 * and 3 refreshes (`shares`): neither number is the other's inverse. The rate counts every image
 * drawn, a withheld one too: what computing costs; `shownRate` counts those that went on the canvas.
 */
export function explainWindow(times: WindowTimes): FrameWindow {
  const intervalMs = timeStat(times.intervals, times.intervalBoundMs)
  // An image drawn at the window's interval, by its mean CPU and GPU times.
  const drawnAt = (interval: number | undefined) =>
    explainFrame({
      intervalMs: interval ?? null,
      refreshMs: times.refreshMs,
      cpuMs: times.cpuMs?.mean ?? null,
      gpuMs: times.gpuMs?.mean ?? null,
      held: false,
    })
  const { refreshes, bound, toNextRefreshMs } = drawnAt(intervalMs?.p50)
  const { held, shown, shownTimed } = verdictCounts(times.images)
  return {
    refreshes,
    bound,
    toNextRefreshMs,
    waitMs: drawnAt(intervalMs?.mean).waitMs,
    intervalMs,
    rate: intervalMs && rateOf(intervalMs.mean),
    // The time the drawn images took, over the ones shown in it: a withheld image is time spent
    // with nothing new on the canvas.
    shown,
    shownRate:
      intervalMs && shownTimed ? rateOf((intervalMs.mean * intervalMs.n) / shownTimed) : null,
    cpuMs: times.cpuMs,
    held,
    rateAtNextRefresh:
      toNextRefreshMs === null ? null : rateOf((refreshes! - 1) * times.refreshMs!),
    shares: refreshShares(times.images),
    stutters: intervalMs && stuttersOf(times.intervals, intervalMs.p50),
  }
}
