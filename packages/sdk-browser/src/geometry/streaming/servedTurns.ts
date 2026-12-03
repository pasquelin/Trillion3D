import { yieldToEventLoop } from '../../frame/scheduling.ts'
import type { FrameClock } from '../integration/frameBudget.ts'

/**
 * The turns of reads whose bytes are already in memory (`served.ts`), over the main thread: with
 * no round trip to wait for, every read a page streamer chains — a read settled, its job ended,
 * the next one started — would run in the task that asked for the first. A slice of `clock` runs
 * them by the engine's one budget rule (`createFrameBudget`): its first turn always, then turns
 * while the clock is within its share; a turn past it waits for the next task, which opens the
 * next slice. The clock runs across the work each turn wakes — the job it settles, the page its
 * askers take —, so the turn that follows is admitted after that work, not before. The reads a
 * streamer starts at once all pass at the slice's start: at most its transfers in flight.
 */
export function createServedTurns(
  clock: Pick<FrameClock, 'open' | 'admits' | 'spend'>,
  nextTask: () => Promise<void> = yieldToEventLoop,
) {
  clock.open()
  let opening: Promise<void> | undefined
  const nextSlice = () =>
    (opening ??= nextTask().then(() => {
      opening = undefined
      clock.open()
    }))
  /** Resolves once a slice admits this turn: the caller's work then runs inside that slice. */
  return async () => {
    while (!clock.admits()) await nextSlice()
    clock.spend()
  }
}
