/** How many binds a lit program the lighting no longer lends keeps its groups: past one view's
 *  frame and the next, so that the views of a page that share the lighting, each lit by a program
 *  of its own, keep theirs.
 *  @internal */
export const RESTING_BINDS = 8

/**
 * The lit programs a lighting stopped lending, each with the bind it was last lent at. One left
 * unlent for `RESTING_BINDS` binds gives its groups back (`release`): what it named last — the
 * targets of a size the canvas left, a frame's surfaces — is let go, where it was held for as long
 * as the program stayed in its table; lent again, it makes them anew.
 */
export function createRestingPrograms<P extends { release(): void }>() {
  const resting = new Map<P, number>()
  let binds = 0
  // One walk of the table, made once: a `for … of` over it made an iterator and an entry at each bind
  // while a program rests.
  const releaseIfLong = (since: number, program: P) => {
    if (binds - since < RESTING_BINDS) return
    program.release()
    resting.delete(program)
  }
  return {
    /** The program `lent` lights this bind, `was` the one the bind before lent. */
    lend(was: P | undefined, lent: P | undefined) {
      binds++
      if (was && was !== lent) resting.set(was, binds)
      if (lent) resting.delete(lent)
      if (resting.size !== 0) resting.forEach(releaseIfLong)
    },
  }
}

export type RestingPrograms<P extends { release(): void }> = ReturnType<
  typeof createRestingPrograms<P>
>
