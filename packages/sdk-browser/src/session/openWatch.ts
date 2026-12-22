import { later } from '../frame/scheduling.ts'

/**
 * How long a session may prepare in silence. Not a limit on the work, which goes on, and not a
 * value any scene tuned: the moment a page left with an empty canvas is told where the opening
 * waits. It stands for a human's patience before a blank view reads as broken; any value from a
 * few seconds to a minute says the same thing, only sooner or later.
 */
const OPENING_REPORT_MS = 10_000

/** One thing on its way to a load: what it is, in words, and a count that moves as it advances — the
 *  programs landed, the pages installed, the bytes read —, so a long wait that goes on is told from
 *  one that stands still. */
export type Waited = { readonly what: string; readonly done: number }

/** What a look at a load finds: where it stands should nothing be on its way (`at`), and what is on
 *  its way to it (`waits`), empty when nothing is. */
export type Standing = { readonly at: string; readonly waits: readonly Waited[] }

/** The looks in a row a wait may stand still before it is warned of: a minute at the watch's pace. */
const STILL_LOOKS = 6

/** How a watch's line goes on, after the seconds waited: `text`, and whether it is a warning. */
type Line = { readonly text: string; readonly warns: boolean }

/** What a watch says of one look after another (`watch`), `null` for nothing: each line's rule. */
function lines(delayMs: number) {
  let words = '',
    mark = '',
    still = 0,
    idle = true,
    idleSaid = false,
    stillSaid = false
  return (found: Standing | null): Line | null => {
    const wasIdle = idle,
      waits = found?.waits ?? []
    idle = !!found && !waits.length
    const now = waits.map(({ what }) => what).join('; '),
      stands = waits.map(({ what, done }) => `${what} ${done}`).join('; '),
      other = now !== words
    still = stands === mark ? still + 1 : 0
    words = now
    mark = stands
    if (!found) return null
    if (!waits.length) {
      // A whole delay is given from the creation, from what begins to be awaited, and from the last
      // thing that came: the frame it was awaited for may be a moment behind it.
      if (!wasIdle || idleSaid) return null
      idleSaid = true
      return { text: found.at, warns: true }
    }
    if (other) return { text: `it waits for: ${now}`, warns: false }
    if (still < STILL_LOOKS || stillSaid) return null
    stillSaid = true
    const seconds = (STILL_LOOKS * delayMs) / 1000
    return { text: `it still waits, unchanged for ${seconds} s, for: ${now}`, warns: true }
  }
}

/**
 * Looks every `delayMs` at a load that has not come, till it is `'over'` or the watch is ended: `look`
 * finds where it stands, `null` while nothing of it is awaited. What is on its way is told as an
 * information, again each time it is something else: a slow compile is no fault. Two things are
 * warned of, once each: nothing is on its way, and a wait that stood still for `STILL_LOOKS` looks —
 * a promise nothing resolves is named, never silent. `said` writes a line, `after` the seconds
 * waited. Returns the watch's end.
 */
function watch(
  look: () => Standing | null | 'over',
  said: (after: string, text: string) => string,
  delayMs: number,
) {
  const lineOf = lines(delayMs)
  let looks = 0
  const again = () => {
    looks++
    const found = look()
    if (found === 'over') return
    timer = later(again, delayMs)
    const line = lineOf(found)
    if (line)
      console[line.warns ? 'warn' : 'info'](said(`${(looks * delayMs) / 1000} s`, line.text))
  }
  let timer = later(again, delayMs)
  return () => clearTimeout(timer)
}

/** Who hears each step an opening notes, as `diagnose` says it: its world's loading
 *  (`world/loading/state.ts`), what a person in front of the canvas is told. */
export type OpeningHeard = (
  phase: string,
  message: string,
  context?: Record<string, unknown>,
) => void

/** No program compiling. */
const NONE: readonly Waited[] = []

/**
 * Watches one session's opening: `note` records each step it reports, told to `heard` until `done`;
 * while `done` has not been called, the console is told the step it waits in, what it reads
 * (`awaits`) and the programs that compile on its device (`compiling`), and warned once none moved
 * for a while (`watch`).
 */
export function watchOpening(
  manifestUrl: string,
  delayMs = OPENING_REPORT_MS,
  heard?: OpeningHeard,
  compiling: () => readonly Waited[] = () => NONE,
) {
  let step = 'start',
    moves = 0,
    reads: () => readonly Waited[] = () => NONE,
    open = true
  const end = watch(
    () => ({ at: step, waits: [{ what: step, done: moves }, ...reads(), ...compiling()] }),
    (after, text) =>
      `[trillion3d] ${manifestUrl || 'world'}: the session has not opened after ${after}: ${text}`,
    delayMs,
  )
  return {
    note(phase: string, message: string, context?: Record<string, unknown>) {
      step = `${phase} (${message})`
      moves++
      if (open) heard?.(phase, message, context)
    },
    /** The step under way advanced, with nothing to say of it: bytes of its files arrived. */
    moved: () => void moves++,
    /** What else the opening waits for, read at each look: the pages its queue reads. */
    awaits: (more: () => readonly Waited[]) => void (reads = more),
    done() {
      open = false
      end()
    },
  }
}

/**
 * Watches a world's first frame, from its creation till one is drawn (`'over'`): `stage` says where
 * the world stands and what is on its way to that frame, `null` while none is awaited — an empty
 * scene, a world told not to draw —, looked at again then: a scene filled later is watched too. A
 * scene that holds something and has nothing on its way says so, rather than leaving a blank canvas
 * alone (`watch`). Returns the watch's end, which its world calls when disposed: the timer goes, and
 * with it all `stage` reaches.
 */
export const watchFirstFrame = (
  stage: () => Standing | null | 'over',
  delayMs = OPENING_REPORT_MS,
) =>
  watch(
    stage,
    (after, text) => `[trillion3d] no frame drawn ${after} after the world began: ${text}`,
    delayMs,
  )
