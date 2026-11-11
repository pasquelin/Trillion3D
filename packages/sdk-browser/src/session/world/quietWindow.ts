/**
 * THE WORLD'S QUIET WINDOW: how long what a world draws stays unchanged before the world takes it as
 * still and draws it the static way — a cell of placements merged (`assemblies/`), a geometry its
 * rewrites turned dynamic cut static again (`dynamic/dynamicSettle.ts`) —, read on the real seconds
 * its frames lived, and the one timer each of them is stepped by once a wait passed (`later`).
 */
import { cpuNow } from '../../diagnostic/time/stopwatch.ts'

/** How long a thing stays unchanged before the world takes it as still. */
export const QUIET_MS = 500

/** The time `held`'s waits read, in milliseconds: the wall clock, or, for a world on a fixed time
 *  step (`WorldOptions.fixedTimeStep`), the real seconds its frames lived (`parts.clock`), whatever
 *  its clock's pause and dilation — the reference's `-FixedTimeStep`: two runs of one sequence of
 *  frames then take the same things as still at the same frames (a merge lands when its worker
 *  answers), a paused world's included. */
export const quietNow = (held: Pick<QuietTimer, 'parts'>) => held.parts.clock?.() ?? cpuNow()

/** What a quiet timer steps: its one timer and when it fires, what it reads of the world — the clock
 *  it waits on among them (`quietNow`) —, and what it wakes: a frame asked, or a step of its own. */
export type QuietTimer = {
  timer: ReturnType<typeof setTimeout> | undefined
  timerAt: number
  parts: { clock?: () => number }
  wake(seat: false): void
}

/**
 * `held` woken once `delay` passed on its clock (`QUIET_MS` by default): one timer at a time, the
 * earliest asked standing — a later one is asked by the step it wakes. On a fixed time step the delay
 * passes as the world's frames are drawn, and the timer, on the wall clock, only wakes it: a world
 * that draws on demand lives one step a wake.
 */
export function later(held: QuietTimer, delay = QUIET_MS) {
  const at = quietNow(held) + delay
  if (held.timer !== undefined && held.timerAt <= at) return
  clearTimeout(held.timer)
  held.timerAt = at
  held.timer = setTimeout(
    () => {
      held.timer = undefined
      held.wake(false)
    },
    Math.max(0, delay),
  )
}
