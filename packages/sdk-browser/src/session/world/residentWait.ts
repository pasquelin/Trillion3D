/**
 * HOW LONG A WORLD WAITS ON A SOURCE JOINED IN PLACE BEFORE IT TAKES THE PLACE OF WHAT DRAWS NOW:
 * a merged cell's mesh, its placements drawing meanwhile (`assemblies/stepping.ts`), and the row a
 * mesh moves to, the one it leaves drawing meanwhile (`batches.ts`, `handOver`). Each waits until
 * the session draws it with every page resident (`PlacementGrowth.sourceResident`) — the row a mesh
 * moves to, with the pages the camera asks of it (`EngineSceneUpdates.sourceAsked`) —, counted in
 * the time between the world's steps.
 */

/** How long a source may wait on all its pages, counted in the time between steps (`STEP_MS_MAX`
 *  at most each): a page in the background, whose frames stop, counts none, whatever the
 *  display's rate. Declared, not derived: it bounds the frames a still scene draws for a source
 *  whose pages the pool never holds whole. */
export const LIVE_MS = 30_000

/** The most one step counts towards `LIVE_MS`. */
const STEP_MS_MAX = 100

/** The time a step at `now` counts since the last one, at `last` (none: the first, which counts
 *  none). */
export const stepSpan = (now: number, last: number | undefined) =>
  Math.min(now - (last ?? now), STEP_MS_MAX)
