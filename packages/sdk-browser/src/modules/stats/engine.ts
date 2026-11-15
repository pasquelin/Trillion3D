/** The stats module's light door to the rest of the engine, in the browser: its start, which the
 *  world's modules run, its handle and the world it watches; the panel and its report load behind
 *  the code families (`check:module-borders`). */
export { startStats, type StatsHandle } from './startStats.ts'
export type { StatsSource } from './collect.ts'
