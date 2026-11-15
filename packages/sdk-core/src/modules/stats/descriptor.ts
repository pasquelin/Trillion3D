import { defineModule, type ModuleState } from '../descriptor.ts'
import type { StatsParts } from './report.ts'

/** The tabs of the panel, in their fixed order; `page` (all the page's worlds and views) comes
 *  first and exists only on a page of several worlds or views; `why` (why each image was drawn
 *  or held) comes last, read only while it is shown. Here, beside the module's parts it names, so
 *  the descriptor a world reads at its creation draws in none of the report's counters
 *  (`counters.ts`), which load with the panel. */
export const STATS_TABS = ['page', 'gpu', 'cpu', 'shadows', 'memory', 'scene', 'why'] as const
export type StatsTab = (typeof STATS_TABS)[number]

/** The parts of the stats module: each tab's numbers, then the panel. */
const STATS_PART_NAMES = [...STATS_TABS, 'panel'] as const

/** The stats module: the profiler overlay and the report behind it. Off unless a source switches it
 *  on; each tab's numbers and the panel are parts, each switched alone. */
export const STATS_MODULE = defineModule({
  name: 'stats',
  summary:
    'The profiler overlay and the report behind it: the numbers of each tab and the panel, each a part.',
  enabledByDefault: false,
  requires: [],
  parts: STATS_PART_NAMES,
})

/** Which parts of the stats module run, from the merged parts of its state: a part the state does
 *  not name is on, `false` is off. */
export function statsParts(state: ModuleState['parts'] | undefined): StatsParts {
  const on = (part: string) => state?.[part] !== false
  return Object.fromEntries(STATS_PART_NAMES.map((part) => [part, on(part)])) as StatsParts
}
