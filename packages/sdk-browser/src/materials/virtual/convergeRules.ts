/** Convergence turns at most: beyond that, what is missing is published, never waited for forever. */
const CONVERGE_LIMIT = 64

/** Images a convergence draws at most over the cycle's `phases`: the turns, then room for a whole
 *  quiet round (`texturesConverged`) after the last tile served — at a low render scale a round
 *  outnumbers the turns. */
export const convergeBound = (phases: number) => CONVERGE_LIMIT + 2 * phases

/** Images in a row that hear every pixel's missing picks: a convergence image asks them on every
 *  other row, the rows swapping each image (`feedbackMissing`, `requestWgsl.ts`). */
const ROWS_HEARD = 2

/**
 * True once a convergence may stop: a whole round of the cycle's `phases` jitter phases in a row
 * asked for nothing new — two images at least, so that every row asked (`ROWS_HEARD`), at a
 * barrier that takes no picture or without temporal accumulation —, and nothing is waited for that
 * will come.
 */
export const texturesConverged = (
  quiet: number,
  phases: number,
  pending: number,
  reading: boolean,
) => quiet >= Math.max(phases, ROWS_HEARD) && (!pending || !reading)

/** True while the drain draws one more image: a page made or unmade resident after the last image
 *  (`seen`, `now`: the pool's residency revision), which no shadow map saw yet — the pages it
 *  stales are drawn again within the barrier; or shadows unsettled. */
export const drainsAgain = (seen: unknown, now: unknown, unsettled: () => boolean) =>
  seen !== now || unsettled()

/**
 * The passes after the last tile served or left pending whose speaking pixels name what is missing and that the view waits through (`counters.verifying`): one pixel in 256 speaks on an ordinary image and
 * a request wavers with the jitter, so a view that stopped asking after a few images may only have been unheard. The rule of the barrier (`texturesConverged`) holds on the live loop: a
 * whole round of the cycle's `phases`, two images at least for the rows, and one more for the feedback that comes back an image later; the same in every world whatever its phase.
 */
export const verifyImages = (phases: number) => Math.max(phases, ROWS_HEARD) + 1
