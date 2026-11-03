import type { TimeWindow } from '../../../../sdk-core/src/diagnostic/frameTime.ts'
import {
  timeRowFigures,
  type StatsTimeSpan,
} from '../../../../sdk-core/src/modules/stats/report.ts'
import { createRings } from '../../../../math/src/sequence/rings.ts'
import type { WhyWindow } from '../../diagnostic/why/types.ts'

/** The seconds the history keeps: five minutes, one point a time window (a second). */
export const HISTORY_SECONDS = 300

/** One second of the history: when it was read (`performance.now()`, ms), the image interval's
 *  mean and longest, the GPU's and the CPU's means and longest (`NaN` unmeasured), the
 *  stutters among its images (`FrameWindow.stutters`) and the causes its images named (the why
 *  windows read in that second, every view's; none while the why instrument is not read). */
export interface HistoryPoint {
  readonly at: number
  readonly frameMs: number
  readonly frameMaxMs: number
  readonly gpuMs: number
  readonly gpuMaxMs: number
  readonly cpuMs: number
  readonly cpuMaxMs: number
  readonly stutters: number
  readonly causes: readonly string[]
}

/** A time's mean and longest, `NaN` when unmeasured. */
const meanOf = (stat: { mean: number } | null | undefined) => stat?.mean ?? NaN
const maxOf = (stat: { max: number } | null | undefined) => stat?.max ?? NaN

/** A time window as the history reads it: the window, and what the report's time rows of it are
 *  made of (`StatsTimeSpan`: its GPU part, the stages, passes and CPU stages shown). */
export type HistorySpan = StatsTimeSpan & { readonly time: TimeWindow }

/** A point's figures, each a ring of the history's (`HistoryPoint` but its causes). */
const FIGURES = [
  'at',
  'frameMs',
  'frameMaxMs',
  'gpuMs',
  'gpuMaxMs',
  'cpuMs',
  'cpuMaxMs',
  'stutters',
] as const satisfies readonly (keyof HistoryPoint)[]

/** The figures of `time`'s point, read at `at`, in `FIGURES`' order. */
const figuresOf = ({ frame, gpu }: TimeWindow, at: number) => [
  at,
  meanOf(frame.intervalMs),
  maxOf(frame.intervalMs),
  meanOf(gpu.frame),
  maxOf(gpu.frame),
  meanOf(frame.cpuMs),
  maxOf(frame.cpuMs),
  frame.stutters ?? 0,
]

/** Rings of `HISTORY_SECONDS` values by key, one a key (`createRings`), each given a value at each
 *  `push` — `NaN` for a key `values` lacks —, so every ring ends on the last point; a key first
 *  given late has no value before it. */
function keyedRings() {
  const rings = new Map<string, ReturnType<typeof createRings>>()
  return {
    push(values: ReadonlyMap<string, number>) {
      for (const [key, ring] of rings) ring.push(0, values.get(key) ?? NaN)
      for (const [key, value] of values) {
        if (rings.has(key)) continue
        const ring = createRings(1, HISTORY_SECONDS)
        ring.push(0, value)
        rings.set(key, ring)
      }
    },
    /** The last `count` values of `key`, oldest first, `NaN` before its first; empty for a key
     *  never given. */
    last(key: string, count: number): number[] {
      const held = rings.get(key)?.ordered(0)
      if (!held) return []
      return Array.from({ length: count }, (_, i) => held[held.length - count + i] ?? NaN)
    },
    keys: () => rings.keys(),
    clear: () => rings.clear(),
  }
}

/** The points `figures` (a ring a figure, `FIGURES`' order) and `caused` (a ring a cause, 1 where it
 *  was named) hold, oldest first. */
function pointsOf(
  figures: ReturnType<typeof createRings>,
  caused: ReturnType<typeof keyedRings>,
): HistoryPoint[] {
  const [at, frameMs, frameMaxMs, gpuMs, gpuMaxMs, cpuMs, cpuMaxMs, stutters] = FIGURES.map(
    (_, k) => figures.ordered(k),
  )
  const marks = [...caused.keys()].map((name) => [name, caused.last(name, at.length)] as const)
  return at.map((when, i) => ({
    at: when,
    frameMs: frameMs[i],
    frameMaxMs: frameMaxMs[i],
    gpuMs: gpuMs[i],
    gpuMaxMs: gpuMaxMs[i],
    cpuMs: cpuMs[i],
    cpuMaxMs: cpuMaxMs[i],
    stutters: stutters[i],
    causes: marks.filter(([, named]) => named[i] === 1).map(([name]) => name),
  }))
}

/**
 * The instruments' history of the last `HISTORY_SECONDS`, kept by the collector beside the windows
 * it reads (one mechanism for every level of the panel): a point a time window (`push`), its
 * figures in rings (`createRings`), the causes the why windows of that second named (`note`) and
 * each time row's value a second (`series`: the report's own, `timeRowFigures`, so a table's Avg
 * and its trend are one figure) in a ring of their own by series key, every ring ending on the
 * last point. Nothing is read for it: it keeps what the readers already read. `version` moves at
 * each point and clear: what draws the history again only when it changed.
 */
export function frameHistory() {
  const figures = createRings(FIGURES.length, HISTORY_SECONDS)
  const rows = keyedRings(),
    caused = keyedRings()
  // The rows' values of the last point, and the causes noted for the next: maps rewritten a second.
  const values = new Map<string, number>(),
    causes = new Map<string, number>()
  let version = 0,
    built = -1,
    made: HistoryPoint[] = []
  return {
    /** Notes the causes `window`'s images named, for the next point. */
    note(window: WhyWindow) {
      for (const counts of Object.values(window.counts))
        for (const name of Object.keys(counts?.causes ?? {})) causes.set(name, 1)
    },
    /** Adds the point of `span`'s window, read at `at`: its figures, its causes, each time row's
     *  value (`timeRowFigures`). */
    push(span: HistorySpan, at: number) {
      figuresOf(span.time, at).forEach((value, i) => figures.push(i, value))
      caused.push(causes)
      causes.clear()
      values.clear()
      timeRowFigures(span, (key, value) => {
        if (value !== null) values.set(key, value)
      })
      rows.push(values)
      version++
    },
    /** The points kept, oldest first, made again once a version. */
    points(): readonly HistoryPoint[] {
      if (built !== version) [made, built] = [pointsOf(figures, caused), version]
      return made
    },
    /** The last `n` values of the row of series key `key` (`seriesKey`), oldest first, `NaN` where
     *  it had none; empty for a row never read. */
    series: (key: string, n: number): number[] =>
      rows.last(key, Math.min(n, figures.values(0).length)),
    /** What moves at each point and clear. */
    version: () => version,
    /** Forgets every point: the window starts again. */
    clear() {
      figures.clear()
      rows.clear()
      caused.clear()
      causes.clear()
      version++
    },
  }
}

export type FrameHistory = ReturnType<typeof frameHistory>
