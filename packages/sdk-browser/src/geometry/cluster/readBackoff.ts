/**
 * THE WAITS OF A READ THAT FAILED IN A WAY THAT MAY PASS, one rule for every file the engine reads:
 * `checked`'s quick tries, each after a full-jitter exponential wait — never at once, never in step
 * with the other reads that failed with it —, and the spread of the longer waits of the
 * connectivity gate (`connectivity.ts`) and of the streamer's keys (`../streaming/failures.ts`).
 */

/** The requests `checked` makes for one read before it gives its failure to its caller. */
export const QUICK_TRIES = 6
/** The first quick wait's bound, ms: it doubles at each failure in a row. */
const QUICK_BASE_MS = 250
/** The longest quick wait, ms. */
const QUICK_CAP_MS = 8_000

/** The wait before the next request of a read after its `failures`-th failure in a row: `floor`,
 *  the wait its server asked (`Retry-After`), then uniform under `QUICK_BASE_MS · 2^(failures − 1)`,
 *  at most `QUICK_CAP_MS` (full jitter): reads its server held back together go apart. */
export const quickWait = (failures: number, floor = 0) =>
  floor + Math.random() * Math.min(QUICK_CAP_MS, QUICK_BASE_MS * 2 ** (failures - 1))

/** `ms` spread over ±25 %: waits begun together end apart. */
export const spread = (ms: number) => ms * (0.75 + Math.random() / 2)

/** The `run`-th wait of a ladder from `base` ms doubling to `cap`, spread (`spread`), at most `cap`. */
export const ladder = (base: number, cap: number, run: number) =>
  Math.min(cap, spread(Math.min(cap, base * 2 ** (run - 1))))
