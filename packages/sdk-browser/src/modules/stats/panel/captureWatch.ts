/**
 * WHEN A CAPTURE (`capture.ts`) ENDS WITH NO IMAGE COMING: a stall — no image drawn for
 * `IMAGE_WAIT_MS` —, or a load that withholds the view's images past `LOAD_WAIT_MS` before the
 * first one kept, and why a capture that kept none is refused.
 */

/** How long a capture waits for a drawn image before it ends (a stall), ms, counted in steps of
 *  `QUIET_STEP_MS`. */
export const IMAGE_WAIT_MS = 5_000
const QUIET_STEP_MS = 1_000

/** How long a capture waits, before its first image, through a load that withholds the view's
 *  images (`withheld`), ms from the first of them, read at each step: past it, it is refused by
 *  name (`CAPTURE_LOADING`). */
export const LOAD_WAIT_MS = 60_000

/** Why a capture that kept no image is refused, as it ended (`how`): the load never ended
 *  (`CAPTURE_LOADING`), stopped (`signal`'s reason), or no image drawn (`CAPTURE_NO_IMAGE`). */
export const keptNone = (how: 'ended' | 'stalled' | 'loading', signal?: AbortSignal): unknown =>
  how === 'loading'
    ? new Error(
        `CAPTURE_LOADING: the view still loads, its images withheld for ${LOAD_WAIT_MS / 1000} s`,
      )
    : signal?.aborted
      ? signal.reason
      : new Error(`CAPTURE_NO_IMAGE: no image drawn in ${IMAGE_WAIT_MS / 1000} s`)

/** The watch of a capture's images (`followImages`), told each image drawn (`drawn`) and each one
 *  withheld before the first kept (`withheld`): at each step it ends the capture as a stall past
 *  `IMAGE_WAIT_MS` with no image drawn, or, waiting for the load, past `LOAD_WAIT_MS` since the
 *  first image withheld (`'loading'`, the page's clock: steps held back by the page are no shorter
 *  wait), telling the wait meanwhile (`loading`). */
export function watchImages(
  end: (how: 'stalled' | 'loading') => void,
  loading?: (sinceMs: number) => void,
) {
  let quiet = 0,
    since: number | null = null
  const timer = setInterval(() => {
    if (since !== null) {
      const waited = performance.now() - since
      loading?.(waited)
      if (waited > LOAD_WAIT_MS) return end('loading')
    }
    if (++quiet * QUIET_STEP_MS >= IMAGE_WAIT_MS) end('stalled')
  }, QUIET_STEP_MS)
  return {
    drawn: () => void ((quiet = 0), (since = null)),
    withheld: () => void ((quiet = 0), (since ??= performance.now())),
    stop: () => clearInterval(timer),
  }
}
