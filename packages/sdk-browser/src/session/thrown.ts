import { log } from '../diagnostic/events/log.ts'
import { memoryRefusal, refusedMemory } from '../../../sdk-core/src/contracts/errorCodes.ts'

/** A window an error is reported to: the canvas's, or the global scope's. */
export type Reporter = { reportError?(error: unknown): void }

/**
 * THE ENGINE'S ONE WAY TO SAY AN ERROR IT GOES ON PAST — a page's handler that threw inside the
 * engine's own work, a frame that failed, work held back that failed —: `said` on the console, and
 * the error reported to the page as an uncaught error is (`reportError` of `view`: the canvas's
 * window where the engine knows it, else the global scope), so the page's own error watcher hears
 * it — the browser refusing an allocation by the engine's name for it, `MEMORY_REFUSED` with what
 * the page can do (`memoryRefusal`), never its bare words. Never thrown on, which would stop the
 * work, or, in a host with no page, its process. The session's own work, which every world runs
 * from its core: no instrument.
 */
export function reportUncaught(
  said: string,
  error: unknown,
  view: Reporter | null | undefined = globalThis,
) {
  log.error(said, error)
  view?.reportError?.(refusedMemory(error) ? memoryRefusal(said, error) : error)
}
