import type { StatsReport } from '../../../../../../sdk-core/src/modules/stats/report.ts'
import type { StatsCollector } from '../../collect.ts'
import type { Layout } from '../layout.ts'
import type { PanelWords } from '../panelWords.ts'
import type { ImageStrip } from '../strip.ts'
import type { Timed } from '../clock.ts'
import type { PanelState } from '../build.ts'
import {
  STATS_TABS,
  type StatsTab,
} from '../../../../../../sdk-core/src/modules/stats/descriptor.ts'

/** The details window's tabs, in their order down its left side: the frame as a diagram first, then
 *  each section of the report as the engine declares them (`STATS_TABS`: a section added there is a
 *  tab here by itself), the last minutes, and the page's worlds last (only on a page of several). */
export const DETAILS_TABS = [
  'overview',
  ...STATS_TABS.filter((tab) => tab !== 'page'),
  'history',
  'page',
] as const satisfies readonly (StatsTab | 'overview' | 'history')[]
export type DetailsTab = (typeof DETAILS_TABS)[number]

/** Whether `tab` shows one section of the report. */
export const isSectionTab = (tab: DetailsTab): tab is StatsTab =>
  (STATS_TABS as readonly string[]).includes(tab)

/** A tab's view in its pane: draws the report (`budgetMs` the display's refresh) while its tab is
 *  the one open; made the first time its tab opens. */
export interface PaneView {
  render(report: StatsReport, budgetMs: number): void
  /** Marks the row `key` (a click on the Overview's stage led here) and brings it into view. */
  mark?(key: string): void
}

/** What a tab's view draws with and acts on: the words, the viewer's layout (the stages unfolded)
 *  and what keeps it, the panel's state (the frame's size as last observed), the collector (its history, what is asked, the image pointed at), the image
 *  strip the panel pushes, what draws the open tab again with the last report (`redraw`: a fold, a
 *  sort) or with a report read at once (`reread`: what is asked changed), what opens another
 *  tab at one of its rows (`pick`), and what counts a handler's time as the panel's own (`timed`:
 *  every pointer and click handler of a view not already timed through `redraw` or `reread`). */
export interface PaneContext {
  readonly words: PanelWords
  readonly layout: Layout
  readonly keep: () => void
  readonly state: PanelState
  readonly collector: StatsCollector
  readonly strip: ImageStrip
  readonly redraw: () => void
  readonly reread: () => void
  readonly pick: (tab: DetailsTab, key: string) => void
  readonly timed: Timed
}
