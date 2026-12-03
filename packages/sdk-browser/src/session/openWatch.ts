import { later } from '../frame/scheduling.ts'

/**
 * How long a session may prepare in silence. Not a limit on the work, which goes on, and not a
 * value any scene tuned: the moment a page left with an empty canvas is told where the opening
 * waits. It stands for a human's patience before a blank view reads as broken; any value from a
 * few seconds to a minute says the same thing, only sooner or later.
 */
const OPENING_REPORT_MS = 10_000

/** Who hears each step an opening notes, as `diagnose` says it: its world's loading
 *  (`world/loading/state.ts`), what a person in front of the canvas is told. */
export type OpeningHeard = (
  phase: string,
  message: string,
  context?: Record<string, unknown>,
) => void

/**
 * Watches one session's opening: `note` records each step it reports, told to `heard` until
 * `done`, and if `done` has not been called after `delayMs`, the console is told once, with the
 * step the opening is waiting in. An opening that never settles — a promise nothing resolves — is
 * then named rather than silent.
 */
export function watchOpening(
  manifestUrl: string,
  delayMs = OPENING_REPORT_MS,
  heard?: OpeningHeard,
) {
  let step = 'start',
    open = true
  const timer = later(
    () =>
      console.warn(
        `[trillion3d] ${manifestUrl || 'world'}: the session has not opened after ` +
          `${delayMs / 1000} s; last step: ${step}`,
      ),
    delayMs,
  )
  return {
    note(phase: string, message: string, context?: Record<string, unknown>) {
      step = `${phase} (${message})`
      if (open) heard?.(phase, message, context)
    },
    done() {
      open = false
      clearTimeout(timer)
    },
  }
}

/**
 * Watches a world's first frame: if none was drawn `delayMs` after its creation, `stage` says
 * where the world stands — `null` when there is nothing to report, an empty scene or a frame
 * already drawn, a world disposed — and the console is told once: a scene that holds something
 * and has drawn nothing says so, rather than leaving a blank canvas alone. Returns the watch's
 * end, which its world calls when disposed: the timer goes, and with it all `stage` reaches.
 */
export function watchFirstFrame(stage: () => string | null, delayMs = OPENING_REPORT_MS) {
  const timer = later(() => {
    const at = stage()
    if (at)
      console.warn(`[trillion3d] no frame drawn ${delayMs / 1000} s after the world began: ${at}`)
  }, delayMs)
  return () => clearTimeout(timer)
}
