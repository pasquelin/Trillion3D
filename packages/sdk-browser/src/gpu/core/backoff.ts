/**
 * THE ONE BACKOFF of the engine's retries (#1527): what a refused compile (`../../lighting/deferred/fullscreen.ts`) and a refused GPU grant
 * (`refusal.ts`) wait before they are tried again; a read's longer waits (`ladder`) follow the same formula from their own base and cap.
 * The wait is time, not frames: a view at rest enters no frame, and a page whose frames run fast or slow asks the device at the same pace.
 * It starts at `RETRY_MS`, doubles at each refusal in a row up to `MAX_RETRY_MS`, and is spread by `JITTER` either way, so that the many pipelines and grants a device refused together do not ask it again in one burst.
 */

/** @internal The time, in milliseconds, a refusal first waits before it is tried again. */
export const RETRY_MS = 4000

/** @internal The longest wait between two tries of a refusal that keeps coming: tried on, slowly, as memory may come back. */
export const MAX_RETRY_MS = RETRY_MS * 64

/** @internal The share of a wait it is spread by, either way (a quarter). */
export const JITTER = 0.25

/** The `run`-th wait (one for the first) of a backoff from `base` ms, doubled at each one, capped at `cap`, spread by `JITTER` with `random`
 *  (a number in 0 .. 1, `Math.random`) — the spread never takes it past the cap: the one formula of every spread backoff of the engine, a
 *  read's longer waits (`../../geometry/cluster/readBackoff.ts`) among them. */
export const ladder = (base: number, cap: number, run: number, random = Math.random()) =>
  Math.min(Math.min(base * 2 ** (run - 1), cap) * (1 + JITTER * (2 * random - 1)), cap)

/** The wait, in milliseconds, after the `refusals`-th refusal in a row (one for the first): the backoff (`ladder`) from `RETRY_MS` to
 *  `MAX_RETRY_MS`, spread with `random` (a number in 0 .. 1, `Math.random`). */
export const backoffMs = (refusals: number, random = Math.random()) =>
  ladder(RETRY_MS, MAX_RETRY_MS, refusals, random)
