import { joined, type JoinedObject } from '../../../../../sdk-core/src/runtime/joined.ts'
/** The cadence no reader asks: the timer samples nothing, and counts nothing it did not sample.
 *  Here, where the readers ask, so a reader's ask draws in none of the timer it asks
 *  (`./timingState.ts`). */
export const NEVER = Infinity

/**
 * THE CADENCE OF A GPU TIMER'S READERS: each reader asks the images between two samples it wants
 * (`ask`) until it lets go, and the timer samples at the smallest asked, by it or by a cadence it
 * follows (a session follows its world's readers of the frame's time and the page's debug mode);
 * `NEVER` with none. The cadence is computed on an ask or a release only: the frame path reads one
 * integer (`every`). A switch counts its asks the same way, on while `every !== NEVER`: the
 * session's forced draws (`WebgpuTimingState.forced`), which no timer samples by.
 */
export type Cadence = JoinedObject & {
  /** The smallest cadence asked here or by a cadence followed, `NEVER` with none. */
  readonly every: number
  /** Asks `every` images between two samples until the release it returns is called: 1 for an
   *  `every` that is no finite number. */
  ask(every: number): () => void
  /** `heard` is called on each change of `every`, until the stop it returns is called. */
  follow(heard: () => void): () => void
  /** Stops following: what a closed session calls, so the cadences it followed keep nothing of it. */
  detach(): void
}

/** Whether `cadence` is asked at all: a switch's one test, on while `every !== NEVER`. */
export const isAsked = (cadence: Pick<Cadence, 'every'>) => cadence.every !== NEVER

/** Whether a GPU timer whose stats are `stats` still samples images. One its last reader closed
 *  (`sampleEveryFrames` at `NEVER`) samples none more: its last sample, however old, is no image's
 *  of now, and its times read null. No timer: its times, null, read as they are. */
export const timerSamples = (stats: { sampleEveryFrames: number } | null | undefined) =>
  stats?.sampleEveryFrames !== NEVER

/** The cadence of a reader that reads the samples as they come — a listened channel, debug mode,
 *  the GPU log, the stats module —: one image in twelve, and its neighbour. */
export const READER_EVERY = 12

/** A cadence that follows `followed` (`Cadence`), none asked yet. */
export function createCadence(followed: readonly Cadence[] = []): Cadence {
  const asks: { every: number }[] = [],
    heard = new Set<() => void>()
  let every = NEVER
  const settle = () => {
    let least = NEVER
    for (const asked of asks) least = Math.min(least, asked.every)
    for (const other of followed) least = Math.min(least, other.every)
    if (least === every) return
    every = least
    for (const hear of heard) hear()
  }
  const stops = followed.map((other) => other.follow(settle))
  settle()
  return joined({
    get every() {
      return every
    },
    ask(asked) {
      // Each ask its own, released by identity: two asks of one cadence are two.
      const ask = { every: Number.isFinite(asked) ? Math.max(1, Math.floor(asked)) : 1 }
      asks.push(ask)
      settle()
      let released = false
      return () => {
        if (released) return
        released = true
        asks.splice(asks.indexOf(ask), 1)
        settle()
      }
    },
    follow(hear) {
      heard.add(hear)
      return () => void heard.delete(hear)
    },
    detach() {
      for (const stop of stops) stop()
    },
  })
}
