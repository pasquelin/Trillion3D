import { later } from '../frame/scheduling.ts'

/**
 * How long a session may prepare in silence. Not a limit on the work, which goes on, and not a
 * value any scene tuned: the moment a page left with an empty canvas is told where the opening
 * waits. It stands for a human's patience before a blank view reads as broken; any value from a
 * few seconds to a minute says the same thing, only sooner or later.
 */
const OPENING_REPORT_MS = 10_000

/** What a look at a load under way finds: where it stands should nothing be on its way (`at`), and
 *  what is on its way to it, in words (`waits`), empty when nothing is. */
export type Standing = { readonly at: string; readonly waits: readonly string[] }

/**
 * Looks every `delayMs` at a load that has not come: `look` finds where it stands, `null` once there
 * is nothing to report. While something is on its way, the console is told what, once, as an
 * information — a slow compile is no fault —, and the watch looks again; once nothing is, it is
 * warned, once, and the watch ends: a warning only ever says that nothing comes. `said` writes the
 * line, `after` the seconds waited. Returns the watch's end.
 */
function watch(
  look: () => Standing | null,
  said: (after: string, standing: string, stuck: boolean) => string,
  delayMs: number,
) {
  let looks = 0,
    told = false
  const again = () => {
    looks++
    const found = look()
    if (!found) return
    const after = `${(looks * delayMs) / 1000} s`,
      stuck = !found.waits.length
    if (stuck) return console.warn(said(after, found.at, stuck))
    if (!told) console.info(said(after, `it waits for ${found.waits.join('; ')}`, stuck))
    told = true
    timer = later(again, delayMs)
  }
  let timer = later(again, delayMs)
  return () => clearTimeout(timer)
}

/** Nothing on its way. */
const NONE: readonly string[] = []

/** Who hears each step an opening notes, as `diagnose` says it: its world's loading
 *  (`world/loading/state.ts`), what a person in front of the canvas is told. */
export type OpeningHeard = (
  phase: string,
  message: string,
  context?: Record<string, unknown>,
) => void

/**
 * Watches one session's opening: `note` records each step it reports, told to `heard` until
 * `done`, and if `done` has not been called after `delayMs`, the console is told once what is on its
 * way to it (`compiling`, the programs that compile on its device), or warned, with nothing on its
 * way, of the step the opening is waiting in (`watch`). An opening that never settles — a promise
 * nothing resolves — is then named rather than silent.
 */
export function watchOpening(
  manifestUrl: string,
  delayMs = OPENING_REPORT_MS,
  heard?: OpeningHeard,
  compiling: () => readonly string[] = () => NONE,
) {
  let step = 'start',
    open = true
  const end = watch(
    () => ({ at: `last step: ${step}`, waits: compiling() }),
    (after, standing, stuck) =>
      `[trillion3d] ${manifestUrl || 'world'}: the session has not opened after ${after}` +
      `${stuck ? ';' : ':'} ${standing}`,
    delayMs,
  )
  return {
    note(phase: string, message: string, context?: Record<string, unknown>) {
      step = `${phase} (${message})`
      if (open) heard?.(phase, message, context)
    },
    done() {
      open = false
      end()
    },
  }
}

/**
 * Watches a world's first frame: if none was drawn `delayMs` after its creation, `stage` says where
 * the world stands and what is on its way to that frame — `null` when there is nothing to report, an
 * empty scene or a frame already drawn, a world disposed — and the console is told what is waited
 * for, or warned that nothing is on its way (`watch`): a scene that holds something and has drawn
 * nothing says so, rather than leaving a blank canvas alone. Returns the watch's end, which its world
 * calls when disposed: the timer goes, and with it all `stage` reaches.
 */
export const watchFirstFrame = (stage: () => Standing | null, delayMs = OPENING_REPORT_MS) =>
  watch(
    stage,
    (after, standing) => `[trillion3d] no frame drawn ${after} after the world began: ${standing}`,
    delayMs,
  )
