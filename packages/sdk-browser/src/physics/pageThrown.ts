import { log } from '../diagnostic/events/log.ts'

/**
 * What a page's handler threw from inside the physics' own work — a tick's contacts, the leaves a
 * frame or a session's end tells, a joint's break (`Listeners.tell`) —, which goes on whole: said
 * on the console, and reported as an uncaught error is (`reportError`), so the page's own error
 * watcher hears it, as a frame that fails past the page's call is (`session/world/runtime.ts`).
 */
export function reportThrown(error: unknown) {
  log.error("A physics event's handler threw; the simulation went on", error)
  globalThis.reportError?.(error)
}
