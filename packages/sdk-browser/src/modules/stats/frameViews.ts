import type { TimeStat } from '../../../../sdk-core/src/diagnostic/frameTime.ts'
import { VIEW_ROLE } from '../../diagnostic/why/names.ts'
import { viewName } from '../../diagnostic/why/naming.ts'
import type { SeriesViews } from './frameSeries.ts'

// The views of a frame series as the report reads them (`frameSeries.ts`): each view's time is its
// frame time instrument's mean over its window, by the view's name there (`./timeReader.ts`). The
// report's code, loaded with the panel.

/** The instrument's views' times, by name (`TimeWindow.gpu.views`). */
type ViewTimes = Readonly<Record<string, TimeStat>> | undefined

/** Each page view's name among the instrument's views (`TimeWindow.gpu.views`), by its index:
 *  built once. */
const names: string[] = []
const pageViewName = (index: number) => (names[index] ??= viewName(VIEW_ROLE.pageView, index))

/** The mean GPU time of each view a frame of a series' window listed (`views`), by view index,
 *  from `times`; a hole (a view not listed in the window, or not timed) null. */
export function seriesViews(views: SeriesViews, times: ViewTimes) {
  const list: (number | null)[] = []
  for (const index of views.last.keys()) {
    while (list.length <= index) list.push(null)
    list[index] = times?.[pageViewName(index)]?.mean ?? null
  }
  return list
}

/** The GPU time the views beside the main one took over a series' window (`views`), ms: each view
 *  image of the window at its view's mean GPU time (`times`); null with no view image of a timed
 *  view. */
export function seriesViewsGpuMs(views: SeriesViews, times: ViewTimes) {
  const { seen, index } = views
  let ms: number | null = null
  for (let k = seen.start; k < index.length; k++) {
    const stat = times?.[pageViewName(index[k])]
    if (stat) ms = (ms ?? 0) + stat.mean
  }
  return ms
}
