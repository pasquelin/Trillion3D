// The numbers of a site play (`sitePlay.ts`), read the panel's way: per path of a pass, the frame's
// interval, the images a second, the GPU's and the CPU's times (never added), what limited the
// frame by the panel's own rule (`explainWindow`), the frame kinds, and every field the windows hold
// beyond those (`fields.ts`: the pace's state, whatever it names); across the passes of a path,
// each figure's median and spread, a spread of the interval past 5 % flagged for a replay.
import { HELD_FRAME_VERDICTS } from '../../../packages/sdk-core/src/contracts/metrics.ts'
import { explainWindow, timeStat } from '../../../packages/sdk-core/src/diagnostic/frameWindow.ts'
import type { TimeImage, TimeWindow } from '../../../packages/sdk-core/src/diagnostic/frameTime.ts'
import { summaryOf } from '../../../packages/math/src/scalar/quantile.ts'
import { countBy } from '../../../packages/math/src/sequence/counts.ts'
import { fieldsBeyond } from './fields.ts'
import { loadingOf, type KeptWhy } from './loading.ts'

/** A time window as the panel keeps it (`StatsKeptWindows.time`): the engine's, the options its
 *  reader was opened with, and whatever the engine adds to it. */
export type KeptWindow = TimeWindow & { readonly options?: unknown }

/** A path's span on the world's clock (`TimeImage.atMs`), ms: from `fromAtMs`, before `toAtMs`. */
interface Span {
  readonly fromAtMs: number
  readonly toAtMs: number
}

/** The fields of an image the play reads by name (`TimeImage`): the others are summarised as
 *  they come (`fieldsBeyond`). */
const IMAGE_FIELDS = new Set([
  ...['frame', 'image', 'atMs', 'verdict', 'intervalMs', 'cpuMs', 'gpuMs', 'outsideMs'],
  ...['refreshes', 'bound', 'waitMs', 'toNextRefreshMs'],
])
/** The fields of a window the play reads or leaves by name (`TimeWindow`, `FrameWindow`,
 *  `GpuTimeWindow`, its reader's options): the stages' and passes' times are the panel's
 *  Details', not the cadence's. */
const WINDOW_FIELDS = new Set([
  ...['frames', 'quantumNs', 'cpuClockMs', 'refreshMs', 'images', 'cpu', 'options'],
  ...['frame.intervalMs', 'frame.waitMs', 'frame.rate', 'frame.cpuMs', 'frame.held'],
  ...['frame.rateAtNextRefresh', 'frame.shares', 'frame.stutters', 'frame.refreshes'],
  ...['frame.bound', 'frame.toNextRefreshMs', 'gpu.frame', 'gpu.outside', 'gpu.idleAtMost'],
  ...['gpu.stages', 'gpu.views', 'gpu.sampledFrames', 'gpu.droppedSamples'],
])

/** The finite numbers of `values`: an unmeasured one (`null`) is left out, never read as 0. */
const finite = (values: readonly (number | null | undefined)[]) =>
  values.filter((value): value is number => typeof value === 'number' && Number.isFinite(value))

const within = (atMs: number, { fromAtMs, toAtMs }: Span) => atMs >= fromAtMs && atMs < toAtMs

/** The images of `windows` in `span`, each once by its number in the world. */
function imagesIn(windows: readonly KeptWindow[], span: Span) {
  const seen = new Set<number>()
  const images: TimeImage[] = []
  for (const window of windows)
    for (const image of window.images) {
      if (!within(image.atMs, span) || seen.has(image.image)) continue
      seen.add(image.image)
      images.push(image)
    }
  return images
}

/** The last value `read` gives of `windows`, the latest first; `null` where none gives one. */
function lastOf<T>(windows: readonly KeptWindow[], read: (window: KeptWindow) => T | null) {
  for (let k = windows.length - 1; k >= 0; k--) {
    const value = read(windows[k])
    if (value !== null && value !== undefined) return value
  }
  return null
}

/** What left refreshes out is counted by the loop per window, and the panel reads each window's
 *  bound with that count (`frame.bound`): the path's own explanation counts none. */
const UNCOUNTED = { cadence: null }

/** The windows' bounds — the panel's verdict of each second (`frame.bound`), `none` where it could
 *  not tell — counted, the one most windows name first. */
function boundsOf(windows: readonly KeptWindow[]) {
  const counts = new Map<string, number>()
  for (const { frame } of windows) countBy(counts, frame.bound ?? 'none', 1)
  return [...counts].sort(([, a], [, b]) => b - a)
}

/**
 * A path's numbers from the panel's time windows (`windows`), over the images drawn in `span`: the
 * drawn images' intervals (a held image draws none), their median, 95th percentile and highest, the
 * images a second (1000 over the mean interval, as the panel); the GPU's and the CPU's times of the
 * images that measured them; its refreshes and its wait by the panel's rule over the whole path
 * (`explainWindow`); what limited the frame, as the panel said it of each of the path's windows
 * (`bounds`; `bound` the one most of them name); the images of each kind (`FrameVerdict`); and what
 * the images and windows hold beyond (`fieldsBeyond`). Every figure `null` where nothing measured it.
 */
export function pathNumbers(
  windows: readonly KeptWindow[],
  span: Span,
  whys: readonly KeptWhy[] = [],
) {
  const images = imagesIn(windows, span)
  const read = windows.filter((window) => window.images.some(({ atMs }) => within(atMs, span)))
  const drawn = images.filter(({ verdict }) => !HELD_FRAME_VERDICTS.has(verdict))
  const intervals = finite(drawn.map(({ intervalMs }) => intervalMs))
  const refreshMs = lastOf(read, ({ refreshMs }) => refreshMs)
  const cpuClockMs = lastOf(read, ({ cpuClockMs }) => cpuClockMs) ?? 0
  const quantumMs = (lastOf(read, ({ quantumNs }) => quantumNs) ?? 0) / 1e6
  const gpuMs = timeStat(finite(images.map((image) => image.gpuMs)), quantumMs)
  const cpuMs = timeStat(finite(images.map((image) => image.cpuMs)), cpuClockMs)
  const frame = explainWindow({
    ...UNCOUNTED,
    images,
    intervals,
    refreshMs,
    cpuMs,
    gpuMs,
    intervalBoundMs: cpuClockMs,
  })
  const kinds = new Map<string, number>()
  for (const { verdict } of images) countBy(kinds, verdict, 1)
  const bounds = boundsOf(read)
  return {
    images: images.length,
    windows: read.length,
    refreshMs,
    intervalMs: frame.intervalMs,
    rate: frame.rate,
    gpuMs,
    cpuMs,
    bound: bounds[0]?.[0] ?? null,
    bounds: Object.fromEntries(bounds),
    refreshes: frame.refreshes,
    waitMs: frame.waitMs,
    toNextRefreshMs: frame.toNextRefreshMs,
    shares: frame.shares,
    stutters: frame.stutters,
    kinds: Object.fromEntries(kinds),
    // Whether the world still loaded through the path (`loading.ts`): none read, `null`.
    loading: whys.length ? loadingOf(whys, span) : null,
    beyond: {
      images: fieldsBeyond(images, IMAGE_FIELDS),
      windows: fieldsBeyond(read, WINDOW_FIELDS),
    },
  }
}

export type PathNumbers = ReturnType<typeof pathNumbers>

/** Passes whose figure spreads past this share of their median, the lowest to the highest, are not
 *  one reading: the path is flagged to be played again. */
export const REPLAY_SPREAD = 0.05

/** The figures compared across the passes of a path, each as a pass's numbers give it. */
const FIGURES = {
  intervalP50: (n: PathNumbers) => n.intervalMs?.p50,
  intervalP95: (n: PathNumbers) => n.intervalMs?.p95,
  intervalMax: (n: PathNumbers) => n.intervalMs?.max,
  rate: (n: PathNumbers) => n.rate,
  gpuP50: (n: PathNumbers) => n.gpuMs?.p50,
  gpuP95: (n: PathNumbers) => n.gpuMs?.p95,
  cpuP50: (n: PathNumbers) => n.cpuMs?.p50,
  cpuP95: (n: PathNumbers) => n.cpuMs?.p95,
}
export type Figure = keyof typeof FIGURES

/** The figures whose spread flags a replay: the frame's interval, what the boss judges. */
const FLAGGING: readonly Figure[] = ['intervalP50', 'intervalP95']

/** The passes' values of one figure: their median, lowest and highest, and their spread — the
 *  lowest to the highest over the median, `null` with fewer than two passes. */
function spreadOf(values: readonly number[]) {
  const found = summaryOf(values)
  if (!found) return null
  const { n, p50: median, min, max } = found
  return { n, median, min, max, spread: n > 1 && median > 0 ? (max - min) / median : null }
}

/**
 * A path across the passes that played it (`passes`, `null` for a pass that did not reach it):
 * each figure's median, lowest, highest and spread (`spreadOf`), and the figures of the frame's
 * interval whose spread passes `REPLAY_SPREAD` (`replay`: play the path again before reading it).
 */
export function acrossPasses(passes: readonly (PathNumbers | null)[]) {
  const read = passes.filter((pass): pass is PathNumbers => pass !== null)
  const figures = Object.fromEntries(
    Object.entries(FIGURES).map(([name, figure]) => [name, spreadOf(finite(read.map(figure)))]),
  ) as Record<Figure, ReturnType<typeof spreadOf>>
  const replay = FLAGGING.filter((name) => (figures[name]?.spread ?? 0) > REPLAY_SPREAD)
  return { passes: read.length, figures, replay }
}
