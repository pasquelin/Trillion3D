import { reportUncaught } from '../diagnostic/events/thrown.ts'

/**
 * What a page's handler threw from inside the physics' own work — a tick's contacts, the leaves a
 * frame or a session's end tells, a joint's break (`Listeners.tell`) —, which goes on whole
 * (`reportUncaught`), as a frame that fails past the page's call is
 * (`session/world/runtime.ts`).
 */
export const reportThrown = (error: unknown) =>
  reportUncaught("A physics event's handler threw; the simulation went on", error)
