import {
  HELD_FRAME_VERDICTS,
  SHOWN_FRAME_VERDICTS,
  type FrameMetrics,
} from '../../contracts/metrics.ts'
import { rateOf } from '../../diagnostic/frameStatistics.ts'
import {
  explainFrameInto,
  finiteOrNull,
  type FrameBound,
  type FrameTimes,
} from '../../diagnostic/frameTime.ts'

/**
 * The stats panel's header and summary lines say one image, never a mean: the last image a person
 * was shown, its time the real interval from the image shown before it. Each frame files its own
 * figures here (`fileImage`), the figures the engine's time instrument files in its row
 * (`world.diagnostic.time`: `rafIntervalMs` its `intervalMs`, `cpuFrameMs` its `cpuMs`,
 * `displayRefreshMs` its `refreshMs`, `frameVerdict` its `verdict`, `gpuFrameMs` its `gpuMs`), and
 * the panel reads them as the image lands (`imageFigures`). The window's statistics — mean,
 * median, 95th percentile — stay the time instrument's (`TimeWindow`), in the export and in the
 * details window under their names.
 *
 * Cost: `fileImage` runs on every frame of the world read, in the frame hook: a few field writes,
 * two set lookups, nothing made — O(1), no allocation. `imageFigures().read` runs once per image
 * shown while the panel is visible and not paused, and at the panel's ticks: one image explained
 * (`explainFrameInto`, in place), O(1), no allocation; what the panel writes of it is its own
 * (`../../../../sdk-browser/src/modules/stats/panel/render.ts`).
 */

/** One image's figures, ms, `null` unmeasured: its number in its session (`FrameMetrics.frame`),
 *  its interval, its frame's main-thread time, the display's refresh, and when it was filed (the
 *  panel's clock, `-Infinity` before one). */
export interface ImageRecord {
  frame: number | null
  intervalMs: number | null
  cpuMs: number | null
  refreshMs: number | null
  at: number
}

/** What the frames filed of their images (`fileImage`), each record rewritten in place. */
export interface ImageRecords {
  /** The last image shown (`SHOWN_FRAME_VERDICTS`): its interval is the time from the image shown
   *  before it, the withheld images drawn between summed in. */
  readonly shown: ImageRecord
  /** The last image drawn, shown or withheld: its interval is its own, from the image drawn
   *  before it. */
  readonly drawn: ImageRecord
  /** The last image the GPU timer measured (`FrameMetrics.gpuFrameMs`, `gpuIdleMs`): its number
   *  in its session (`gpuPassMs.frame`), its time, the device's idle before it at most. A few
   *  images behind the one shown at least: its readback never blocks a frame. */
  readonly gpu: { frame: number | null; ms: number | null; idleMs: number | null }
  /** The drawn images' intervals summed since the last image shown; NaN once one was unmeasured.
   *  The first image filed counts its own interval alone: the images drawn before the module
   *  started are not known (it starts with its world, whose first frame measures none). */
  sinceShownMs: number
}

const newRecord = (): ImageRecord => ({
  frame: null,
  intervalMs: null,
  cpuMs: null,
  refreshMs: null,
  at: Number.NEGATIVE_INFINITY,
})

/** The records of a world's images, before any frame. */
export const imageRecords = (): ImageRecords => ({
  shown: newRecord(),
  drawn: newRecord(),
  gpu: { frame: null, ms: null, idleMs: null },
  sinceShownMs: 0,
})

/** `from`'s figures copied into `into`. */
function copyRecord(into: ImageRecord, from: ImageRecord) {
  into.frame = from.frame
  into.intervalMs = from.intervalMs
  into.cpuMs = from.cpuMs
  into.refreshMs = from.refreshMs
  into.at = from.at
}

/**
 * Files a frame's `metrics`, seen at `at`, into `into`: the GPU timer's last sample whenever one
 * is published; a frame held (`frameHeld`, a held verdict) drew no image and files nothing more;
 * an image drawn is the last drawn, its interval summed since the last shown; one shown (a shown
 * verdict, or none from an engine that does not hold its frames) is the last shown, its interval
 * that sum. Returns whether an image was shown. O(1), nothing made: it runs every frame.
 */
export function fileImage(into: ImageRecords, metrics: FrameMetrics, at: number) {
  const gpuMs = finiteOrNull(metrics.gpuFrameMs)
  if (gpuMs !== null) {
    into.gpu.frame = metrics.gpuPassMs?.frame ?? null
    into.gpu.ms = gpuMs
    into.gpu.idleMs = finiteOrNull(metrics.gpuIdleMs)
  }
  const verdict = metrics.frameVerdict
  if (metrics.frameHeld || (verdict && HELD_FRAME_VERDICTS.has(verdict))) return false
  const { drawn, shown } = into
  drawn.frame = metrics.frame ?? null
  drawn.intervalMs = finiteOrNull(metrics.rafIntervalMs)
  drawn.cpuMs = finiteOrNull(metrics.cpuFrameMs)
  drawn.refreshMs = finiteOrNull(metrics.displayRefreshMs)
  drawn.at = at
  into.sinceShownMs += drawn.intervalMs ?? Number.NaN
  if (verdict && !SHOWN_FRAME_VERDICTS.has(verdict)) return false
  copyRecord(shown, drawn)
  shown.intervalMs = finiteOrNull(into.sinceShownMs)
  into.sinceShownMs = 0
  return true
}

/** What the panel's header and summary lines show: one image's figures, ms, `null` unmeasured. */
export interface ImageFigures {
  /** No image drawn in the last window: the view holds its image. */
  held: boolean
  /** Images drawn in the last window and none shown: every one withheld (before the view has
   *  loaded, or a load blocked on slow streaming). The header shows no rate and says so; the lines
   *  say the last image drawn, the screen and a display bound nothing, as none reached it. */
  withheld: boolean
  /** The image the figures say: its number in its session (`FrameMetrics.frame`). */
  frame: number | null
  /** 1000 over `shownMs`: the rate of the last image shown, never a mean; `null` held, withheld,
   *  or its interval unmeasured. */
  fps: number | null
  /** The last image shown's interval: the real time from the image shown before it. */
  shownMs: number | null
  /** The interval of the image the lines say: `shownMs`, or while withheld the last drawn one's. */
  frameMs: number | null
  cpuMs: number | null
  /** The last image the GPU timer measured: this one's, or an earlier one's (`gpuLast`). */
  gpuMs: number | null
  /** The GPU time and idle are an earlier image's than the one said: the timer measures one image
   *  in a few, and its readback comes a few images late. */
  gpuLast: boolean
  /** The device's idle before the image the GPU timer measured, at most. */
  gpuIdleMs: number | null
  /** The interval less the busier processor (`FrameExplained.waitMs`). */
  waitMs: number | null
  /** What the bound processor must give up for one refresh fewer, and the rate that buys; `null`
   *  withheld. */
  toNextRefreshMs: number | null
  rateAtNextRefresh: number | null
  /** What set the image's refreshes (`FrameExplained.bound`); the display's pacing never for an
   *  image withheld, which never reached it. */
  bound: FrameBound | null
  /** The whole refreshes the image shown came after the one before it; `null` withheld. */
  refreshes: number | null
  refreshMs: number | null
}

const noFigures = (): ImageFigures => ({
  held: false,
  withheld: false,
  frame: null,
  fps: null,
  shownMs: null,
  frameMs: null,
  cpuMs: null,
  gpuMs: null,
  gpuLast: false,
  gpuIdleMs: null,
  waitMs: null,
  toNextRefreshMs: null,
  rateAtNextRefresh: null,
  bound: null,
  refreshes: null,
  refreshMs: null,
})

/** `FrameTimes` as `sayImage` writes them, once per read. */
type Times = { -readonly [K in keyof FrameTimes]: FrameTimes[K] }

/** `figures` said of `image` (`null`: none, a still view), the GPU's last sample beside. */
function sayImage(
  figures: ImageFigures,
  image: ImageRecord | null,
  gpu: ImageRecords['gpu'],
  times: Times,
) {
  figures.frame = image?.frame ?? null
  figures.frameMs = image?.intervalMs ?? null
  figures.cpuMs = image?.cpuMs ?? null
  figures.refreshMs = image?.refreshMs ?? null
  figures.gpuMs = gpu.ms
  figures.gpuIdleMs = gpu.ms === null ? null : gpu.idleMs
  figures.gpuLast = gpu.ms !== null && (figures.frame === null || gpu.frame !== figures.frame)
  times.intervalMs = figures.frameMs
  times.refreshMs = figures.refreshMs
  times.cpuMs = figures.cpuMs
  times.gpuMs = gpu.ms
  times.held = image === null
  explainFrameInto(figures, times)
}

/**
 * The panel's figures (`ImageFigures`, one object rewritten in place: `figures`), `read` from the
 * records at `now`, `windowMs` the window a held or withheld view is told over: no image drawn in
 * it (`held`, the frames' own say) holds, and drawn images none of which was shown are withheld.
 * Else the last image shown, its GPU the timer's last sample. O(1), nothing made.
 */
export function imageFigures(windowMs: number) {
  const figures = noFigures()
  const times: Times = { intervalMs: null, refreshMs: null, cpuMs: null, gpuMs: null, held: false }
  return {
    figures,
    read(records: ImageRecords, now: number, held: boolean) {
      const { shown, drawn, gpu } = records
      const withheld = !held && drawn.at >= now - windowMs && shown.at < now - windowMs
      figures.held = held
      figures.withheld = withheld
      sayImage(figures, held ? null : withheld ? drawn : shown, gpu, times)
      const said = !held && !withheld && figures.frameMs !== null
      figures.shownMs = said ? figures.frameMs : null
      figures.fps = said ? rateOf(figures.frameMs!) : null
      if (withheld) {
        figures.refreshes = figures.toNextRefreshMs = null
        if (figures.bound === 'pacing') figures.bound = null
      }
      const { refreshes, refreshMs, toNextRefreshMs } = figures
      figures.rateAtNextRefresh =
        toNextRefreshMs === null || refreshes === null || refreshMs === null
          ? null
          : rateOf((refreshes - 1) * refreshMs)
      return figures
    },
  }
}
