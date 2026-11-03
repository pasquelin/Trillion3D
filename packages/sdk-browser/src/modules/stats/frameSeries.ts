import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'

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

/** Files the views a frame drew at `at`: when each was last listed, and each view image of the
 *  window by its view's index. */
function fileViews(
  last: Map<number, number>,
  seen: Cursor,
  index: number[],
  views: NonNullable<FrameMetrics['views']>,
  at: number,
) {
  for (const view of views) {
    last.set(view.index, at)
    seen.at.push(at)
    index.push(view.index)
  }
}

/** The views beside the main one a series' frames listed, as the report reads them
 *  (`./frameViews.ts`). */
export interface SeriesViews {
  /** When each view the window's frames listed was last listed, by `ViewFrameMetrics.index`; the
   *  engine lists only the views a frame drew. */
  readonly last: ReadonlyMap<number, number>
  /** Each view image of the window, from `seen.start`: when, and its view's index (`index`). */
  readonly seen: Readonly<Cursor>
  readonly index: readonly number[]
}

/**
 * What the frame hook alone tells of one world over the last second: whether it drew (a held
 * frame drew no new image: it is no frame of the series), and the views beside its main one that
 * its frames listed and each view image drawn (`views`). Every time is its frame time
 * instrument's, which the report reads the views with (`./frameViews.ts`).
 */
export function frameSeries() {
  const drawn: Cursor = { at: [], start: 0 },
    last = new Map<number, number>(),
    seen: Cursor = { at: [], start: 0 },
    index: number[] = []
  const views: SeriesViews = { last, seen, index }
  // What `trim` drops beside each cursor's times, and the views it forgets, made once: the frame
  // hook allocates nothing.
  const besideDrawn: number[][] = [],
    besideSeen = [index]
  let before = 0
  const forget = (at: number, view: number) => {
    if (at < before) last.delete(view)
  }
  return {
    /** Files a frame's metrics seen at `at`; false when the frame was held and drew nothing. */
    push(metrics: FrameMetrics, at: number) {
      if (metrics.frameHeld) return false
      drawn.at.push(at)
      fileViews(last, seen, index, metrics.views ?? EMPTY, at)
      return true
    },
    /** Keeps only the last second before `now`. */
    trim(now: number) {
      before = now - WINDOW_MS
      trim(drawn, before, besideDrawn)
      trim(seen, before, besideSeen)
      if (last.size) last.forEach(forget)
    },
    /** Whether no image was drawn in the window. */
    idle: () => drawn.at.length === drawn.start,
    /** The views beside the main one its frames listed, and each view image of the window. */
    views,
  }
}
