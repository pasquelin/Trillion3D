import { cpuNow, msSince } from '../../diagnostic/time/stopwatch.ts'
import { keepCanvasImage, releaseCanvasImage } from '../../gpu/core/canvasHandover.ts'
import type { WorldNotices } from '../../diagnostic/world/worldNotices.ts'
import { entryOf } from '../../../../math/src/sequence/counts.ts'

/** Why a world's session opens again: a lost device, an option the engine cannot take in place
 *  (a budget split, a scope), or its page shown again after it was hidden a while with nobody
 *  waiting on the world — its first image shown, no session opening, no model loading
 *  (`pageLeave.ts`). Content never does: every mesh, material, model and partition joins
 *  the session running, and what it cannot take is refused by name (`noticeRefused`). */
export type ReopenCause = 'device-lost' | 'option' | 'hidden'

/** The measure of a reopen in flight: its causes, its start, the display frames it lasted. */
type Reopening = { causes: Set<ReopenCause>; start: number; frames: number; tick(): void }

/** What a world's reopens keep: the causes asked for the next pass, when the earliest began, the reopen
 *  in flight, and the wait on each session's end. */
type ReopenState = {
  wanted: Set<ReopenCause>
  ends: WeakMap<object, End>
  /** The last session's close a reopen made: the next one is linked to it (`End.next`). */
  last: End | null
  reopening: Reopening | null
  since: number
  frame: ((callback: () => void) => unknown) | undefined
}

/** A session's close: whether it came, why — the causes of the reopen it closed for, none for a
 *  world disposed or a reopen no cause asked —, the close of the session a reopen closed next, and
 *  the waits it ends (`untilEnded`) — each one there until it is over. */
type End = {
  over: boolean
  causes: readonly ReopenCause[]
  next: End | null
  readonly waits: Set<() => void>
}
const newEnd = (): End => ({ over: false, causes: [], next: null, waits: new Set() })
const endOf = ({ ends }: ReopenState, session: object) => entryOf(ends, session, newEnd)

/** `session` closed, for `causes` (none by default): every wait on it ends. */
function endSession(state: ReopenState, session: object, causes: readonly ReopenCause[] = []) {
  const end = endOf(state, session)
  end.over = true
  end.causes = causes
  for (const stop of end.waits) stop()
  end.waits.clear()
  return end
}

/** `session` closed by a reopen for `causes`, linked after the close before it. */
function reopenedFrom(state: ReopenState, session: object, causes: readonly ReopenCause[]) {
  const end = endSession(state, session, causes)
  if (state.last) state.last.next = end
  state.last = end
}

/** Why `session` closed: its causes, then those of every session a reopen closed after it, each
 *  once — what an operation that waited past several closes says of them. None while it is open. */
function closedSince(state: ReopenState, session: object) {
  const causes = new Set<ReopenCause>()
  for (let end = state.ends.get(session); end?.over; end = end.next ?? undefined)
    for (const cause of end.causes) causes.add(cause)
  return [...causes]
}

/** Settles once `waited` has — rejected as it rejects — or `session` closed, whichever comes first:
 *  the wait leaves the session's once over, so a session that lives long holds none of the waits it
 *  outlived, where a race against one promise of its close kept a reaction of every one. */
function untilEnded(state: ReopenState, session: object, waited: Promise<unknown>) {
  const end = endOf(state, session)
  if (end.over) return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    const stop = () => resolve()
    end.waits.add(stop)
    waited.then(
      () => (end.waits.delete(stop), resolve()),
      (error: unknown) => (end.waits.delete(stop), reject(error)),
    )
  })
}

/** The reopen in flight is over: said, drawn or not. */
function settleReopen(
  state: ReopenState,
  notices: Pick<WorldNotices, 'say'>,
  kept: () => number,
  drawn: boolean,
) {
  const by = state.reopening
  if (!by) return
  state.reopening = null
  const causes = [...by.causes]
  notices.say('session-reopen', `The world's session opened again (${causes.join(', ')})`, {
    kind: 'lifecycle',
    cause: causes.join('+'),
    drawn,
    durationMs: msSince(by.start),
    framesWithoutImage: by.frames,
    keptPages: kept(),
  })
}

/** A pass closes a session: its causes join the reopen in flight, or begin one counted in display
 *  frames. */
function joinReopen(state: ReopenState, causes: ReopenCause[], start: number) {
  const { reopening, frame } = state
  if (reopening) {
    for (const cause of causes) reopening.causes.add(cause)
    reopening.start = Math.min(reopening.start, start)
    return
  }
  // One display-frame counter per reopen, stopped once it is said.
  const by: Reopening = {
    causes: new Set(causes),
    start,
    frames: 0,
    tick() {
      if (state.reopening !== by) return
      by.frames++
      frame?.(by.tick)
    },
  }
  state.reopening = by
  frame?.(by.tick)
}

/**
 * THE REOPENS OF A WORLD, KEPT AND JUSTIFIED. Its canvas keeps the image of a session that
 * closes until the next one draws (`canvasHandover.ts`); each reopen is said once that next image
 * is drawn, under `session-reopen`: its causes, its duration — from a device's loss, for one —,
 * the display frames it showed no new image through, and the pages the world's cache still held
 * (`kept`), none of which is fetched again. A session's close ends what waited on it (`untilEnded`): a wait carries on with
 * the next session rather than failing with the one that closed.
 */
export function worldReopens(
  canvas: HTMLCanvasElement,
  notices: Pick<WorldNotices, 'say'>,
  pass: () => void,
  kept: () => number,
) {
  keepCanvasImage(canvas)
  const state: ReopenState = {
    wanted: new Set(),
    ends: new WeakMap(),
    last: null,
    reopening: null,
    since: Infinity,
    frame: globalThis.requestAnimationFrame?.bind(globalThis),
  }
  const settle = (drawn: boolean) => settleReopen(state, notices, kept, drawn)
  /** Asks a pass for `cause`, which that pass carries; `at`, when the cause began (a device's
   *  loss), starts the reopen's measure there. */
  const request = (cause: ReopenCause, at?: number) => {
    state.wanted.add(cause)
    if (at !== undefined) state.since = Math.min(state.since, at)
    pass()
  }
  return {
    request,
    /** A pass begins, `previous` the session it closes, if any: that one is a reopen. */
    closing(previous: object | null) {
      const causes = [...state.wanted],
        start = Math.min(cpuNow(), state.since)
      state.wanted.clear()
      state.since = Infinity
      if (!previous) return
      reopenedFrom(state, previous, causes)
      joinReopen(state, causes, start)
    },
    /** Why `session` closed, and every session closed after it (`closedSince`). */
    closedBy: (session: object): readonly ReopenCause[] => closedSince(state, session),
    /** A session drew: the reopen that led to it is said. */
    drew: () => settle(true),
    /** The page was shown after the reopen in flight waited on it (`pageShown`): its measure starts
     *  now, so it says what the reopen cost, not how long the page was hidden. */
    shown() {
      if (state.reopening) Object.assign(state.reopening, { start: cpuNow(), frames: 0 })
    },
    /** No session follows for now — nothing to draw, or one failed to open: the kept image goes. */
    none() {
      releaseCanvasImage(canvas)
      settle(false)
    },
    /** Settles once `waited` has or `session` closed (`untilEnded`). */
    untilEnded: (session: object, waited: Promise<unknown>) => untilEnded(state, session, waited),
    /** The world is gone: a reopen in flight is said undrawn, its canvas released, and every
     *  wait on its sessions ends. */
    dispose(last: object | null) {
      if (last) endSession(state, last)
      releaseCanvasImage(canvas, true)
      settle(false)
    },
  }
}
