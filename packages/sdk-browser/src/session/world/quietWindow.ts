/**
 * THE WORLD'S QUIET WINDOW: how long what a world draws stays unchanged before the world takes it as
 * still and draws it the static way — a cell of placements merged (`assemblies/`), a geometry its
 * rewrites turned dynamic cut static again (`dynamic/dynamicSettle.ts`) —, read on the world's clock,
 * and the one timer each of them asks a frame by once a wait passed.
 */
import { cpuNow } from '../../diagnostic/time/stopwatch.ts'

/** How long a thing stays unchanged before the world takes it as still. */
export const QUIET_MS = 500

/** The time a world's waits read, in milliseconds: its clock on a fixed time step
 *  (`WorldOptions.fixedTimeStep`, `frames/frames.ts`), else the wall clock. */
export const quietNow = (clock: (() => number) | undefined) => clock?.() ?? cpuNow()

/**
 * A frame asked (`wake`) once `delay` passed on `now` (`QUIET_MS` by default): one timer at a time,
 * the earliest asked standing — a later one is asked by the step it wakes. On a fixed time step the
 * delay passes as the world's frames are drawn, and the timer, on the wall clock, only asks one: a
 * world that draws on demand lives one step a wake.
 */
export function createQuietTimer(now: () => number, wake: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined,
    timerAt = 0
  return {
    later(delay = QUIET_MS) {
      const at = now() + delay
      if (timer !== undefined && timerAt <= at) return
      clearTimeout(timer)
      timerAt = at
      timer = setTimeout(
        () => {
          timer = undefined
          wake()
        },
        Math.max(0, delay),
      )
    },
    /** No frame is asked any more. */
    clear() {
      clearTimeout(timer)
      timer = undefined
    },
  }
}
export type QuietTimer = ReturnType<typeof createQuietTimer>
