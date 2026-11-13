import { log } from './log.ts'

/**
 * What a page's handler threw from inside the engine's own work, which goes on whole: `said` on
 * the console, and the error reported as an uncaught error is (`reportError`), so the page's own
 * error watcher hears it — never thrown on, which would stop the work or, in a host with no page,
 * its process.
 */
export function reportHandlerThrown(said: string, error: unknown) {
  log.error(said, error)
  globalThis.reportError?.(error)
}
