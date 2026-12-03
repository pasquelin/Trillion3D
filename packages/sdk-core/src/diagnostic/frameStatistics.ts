import { mean, summaryOf } from '../../../math/src/scalar/quantile.ts'

/** A frame interval longer than this, in milliseconds, is a stutter. */
export const STUTTER_MS = 50

/** A frame is a stutter when it lasts more than `STUTTER_MS` AND more than this many times the
 *  window's median: a stream that is slow all along (every frame 43 ms) is GPU or CPU bound, its
 *  slowness is not a hitch; only frames far above the usual one are. */
export const STUTTER_OVER_MEDIAN = 2

/** Images a second over a mean interval of `meanMs`: 1000 over the mean, never over a median. */
export const rateOf = (meanMs: number) => 1000 / meanMs

/** The stutters among `values`, intervals ms: those past `STUTTER_MS` and `STUTTER_OVER_MEDIAN`
 *  times their median `p50`. */
export const stuttersOf = (values: readonly number[], p50: number) =>
  values.filter((v) => v > STUTTER_MS && v > STUTTER_OVER_MEDIAN * p50).length

/** The mean, median, 95th, 99th and worst of a list of times. */
export function summarize(values: readonly number[]) {
  if (values.some((v) => !Number.isFinite(v) || v < 0)) return null
  const found = summaryOf(values)
  return (
    found && { mean: found.mean, p50: found.p50, p95: found.p95, p99: found.p99, max: found.max }
  )
}

/** Frame rate and smoothness from the times between frames; `stutters` counts the frames that
 *  are stutters (`STUTTER_MS` and `STUTTER_OVER_MEDIAN`). */
export function frameStatistics(intervals: readonly number[]) {
  const finite = intervals.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b)
  const found = summaryOf(finite)
  if (!found)
    return {
      fps: null,
      p50Ms: null,
      p95Ms: null,
      p99Ms: null,
      onePercentLowFps: null,
      stutters: null,
    }
  const worst = finite.slice(-Math.max(1, Math.ceil(finite.length * 0.01)))
  return {
    fps: rateOf(found.mean),
    p50Ms: found.p50,
    p95Ms: found.p95,
    p99Ms: found.p99,
    onePercentLowFps: 1000 / mean(worst),
    stutters: stuttersOf(finite, found.p50),
  }
}
