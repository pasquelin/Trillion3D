/** The stats module's light door to the rest of the engine, in the browser: its run, which the
 *  world's modules start, its handle and options and the world it watches; the panel and its report
 *  load behind the code families (`check:module-borders`). */
export { runStats, type StatsHandle, type StatsOptions } from './startStats.ts'
export type { StatsSource } from './collect.ts'
