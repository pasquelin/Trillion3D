/**
 * The stats module's light door: what code outside the module reads of it — its descriptor, which
 * the engine's table of modules lists (`../table.ts`), and the reading of its parts a world starts
 * it with, and their type. The report, its counters and the panel's words stay behind it: they load with the panel
 * (`check:module-borders`).
 */
export { STATS_MODULE, statsParts } from './descriptor.ts'
export type { StatsParts } from './report.ts'
