import { log } from '../diagnostic/events/log.ts'

/** A window an error is reported to: the canvas's, or the global scope's. */
export type Reporter = { reportError?(error: unknown): void }

/**
 * THE ENGINE'S ONE WAY TO SAY AN ERROR IT GOES ON PAST — a page's handler that threw inside the
 * engine's own work, a frame that failed, work held back that failed —: `said` on the console, and
 * the error reported to the page as an uncaught error is (`reportError` of `view`: the canvas's
 * window where the engine knows it, else the global scope), so the page's own error watcher hears
 * it — the error as it was thrown: a store the browser refused is already `MEMORY_REFUSED` where
 * the engine made it (`madeAt`), and a page's own error stays the page's. Never thrown on, which
 * would stop the work, or, in a host with no page, its process. The session's own work, which
 * every world runs from its core: no instrument.
 */
export function reportUncaught(
  said: string,
  error: unknown,
  view: Reporter | null | undefined = globalThis,
) {
  log.error(said, error)
  view?.reportError?.(error)
}
