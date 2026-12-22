import { settledAll } from '../../../../sdk-core/src/runtime/deferred.ts'

/** The joins handed to a session and not settled yet, and how many have ended: what tells a wait
 *  for them that goes on from one that stands still (`readiness.ts`, `worldOnItsWay`). */
export function createJoinFlights() {
  const under = new Set<Promise<unknown>>()
  let ended = 0
  return {
    fly(join: Promise<unknown>) {
      under.add(join)
      const end = () => {
        under.delete(join)
        ended++
      }
      void join.then(end, end)
    },
    /** Settles once the joins in flight have; none, nothing. */
    get flying() {
      return settledAll(under)
    },
    /** The joins ended so far, taken or refused: it only rises. */
    get ended() {
      return ended
    },
  }
}

export type JoinFlights = ReturnType<typeof createJoinFlights>
