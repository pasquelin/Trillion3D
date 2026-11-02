import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import type { TimeStat } from '../../../../sdk-core/src/diagnostic/frameTime.ts'
import { VIEW_ROLE, viewName } from '../../diagnostic/why/names.ts'

/** The window the stats module keeps and reports, ms: its means, maxima and rates are over the last second. */
export const WINDOW_MS = 1000

/** Where a series' live window starts: its timestamps and the index of the oldest one kept. */
export interface Cursor {
  readonly at: number[]
  start: number
}

/** Moves `cursor` past the entries older than `before`, and drops them from `at` and the arrays
 *  filed beside it (one splice) only once they are more than half of what is held. */
export function trim(cursor: Cursor, before: number, beside: unknown[][]) {
  const { at } = cursor
  while (cursor.start < at.length && at[cursor.start] < before) cursor.start++
  if (cursor.start * 2 <= at.length) return
  at.splice(0, cursor.start)
  for (const list of beside) list.splice(0, cursor.start)
  cursor.start = 0
}

/** The views of a frame that has none: one frozen list for every missing view. */
const EMPTY: NonNullable<FrameMetrics['views']> = Object.freeze([])

/** A page view's name among the instrument's views (`TimeWindow.gpu.views`), by its index. */
const pageViewName = (index: number) => viewName(VIEW_ROLE.pageView, index)

/** Files the views a frame drew at `at`: when each was last listed, and each view image of the
 *  window by its view's index. */
function fileViews(
  viewLast: Map<number, number>,
  viewSeen: Cursor,
  viewIndex: number[],
  views: NonNullable<FrameMetrics['views']>,
  at: number,
) {
  for (const view of views) {
    viewLast.set(view.index, at)
    viewSeen.at.push(at)
    viewIndex.push(view.index)
  }
}

/**
 * What the frame hook alone tells of one world over the last second: whether it drew (a held
 * frame drew no new image: it is no frame of the series), and the views beside its main one that
 * its frames listed and each view image drawn. Every time is its frame time instrument's
 * (`./timeReader.ts`): a view's is its mean over the instrument's window, by the view's name there.
 */
export function frameSeries() {
  const drawn: Cursor = { at: [], start: 0 },
    viewSeen: Cursor = { at: [], start: 0 },
    viewIndex: number[] = []
  // When each view was last listed, by `ViewFrameMetrics.index`; the engine lists only the views a
  // frame drew.
  const viewLast = new Map<number, number>()
  return {
    /** Files a frame's metrics seen at `at`; false when the frame was held and drew nothing. */
    push(metrics: FrameMetrics, at: number) {
      if (metrics.frameHeld) return false
      drawn.at.push(at)
      fileViews(viewLast, viewSeen, viewIndex, metrics.views ?? EMPTY, at)
      return true
    },
    /** Keeps only the last second before `now`. */
    trim(now: number) {
      const before = now - WINDOW_MS
      trim(drawn, before, [])
      trim(viewSeen, before, [viewIndex])
      for (const [index, at] of viewLast) if (at < before) viewLast.delete(index)
    },
    /** The mean GPU time of each view a frame of the window listed, by view index, from `times`
     *  (the instrument's views); a hole (a view not listed in the window, or not timed) null. */
    views(times: Readonly<Record<string, TimeStat>> | undefined) {
      const list: (number | null)[] = []
      for (const index of viewLast.keys()) {
        while (list.length <= index) list.push(null)
        list[index] = times?.[pageViewName(index)]?.mean ?? null
      }
      return list
    },
    /** Whether no image was drawn in the window. */
    idle: () => drawn.at.length === drawn.start,
    /** The GPU time the views beside the main one took over the last second, ms: each view image
     *  of the window at its view's mean GPU time (`times`, the frame time instrument's); null with
     *  no view image of a timed view. */
    viewsGpuMs(times: Readonly<Record<string, TimeStat>> | undefined) {
      let ms: number | null = null
      for (let k = viewSeen.start; k < viewIndex.length; k++) {
        const stat = times?.[pageViewName(viewIndex[k])]
        if (stat) ms = (ms ?? 0) + stat.mean
      }
      return ms
    },
  }
}
