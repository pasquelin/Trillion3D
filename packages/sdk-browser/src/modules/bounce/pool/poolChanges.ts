/** What a pool's pass is told: the lights changed (`restart`), the cache is discarded (`discard`, a full update), what the traces read
 *  moved with no restart said (`inputs`), the view turned about its eye (`turned`). */
type PoolChange = { restart: boolean; discard: boolean; inputs: boolean; turned: boolean }

const NONE: Readonly<PoolChange> = { restart: false, discard: false, inputs: false, turned: false }
const KEYS = Object.keys(NONE) as (keyof PoolChange)[]

/**
 * WHAT A POOL'S NEXT PASS IS TOLD (#1598): `asked` since the last pass — the first a full update —, taken whole by the pass that encodes
 * them (`take`), and asked again where the encoder that carried that pass is dropped: it never ran, so no probe was traced since.
 * What each encoder took is its own (`flight`): two encoded before the first settles forget nothing of each other's. A record is
 * used again once its encoder settled, so an image makes none.
 */
export function createPoolChanges() {
  const asked: PoolChange = { ...NONE, discard: true }
  const makeFlight = () => {
    const sent: PoolChange = { ...NONE }
    const flight = {
      sent,
      /** The encoder that carried the pass submitted: it keeps what it took. */
      submitted() {
        Object.assign(sent, NONE)
      },
      /** The encoder settled, after `submitted` where the queue took it: what a dropped one took is asked again. */
      settled() {
        for (const key of KEYS) asked[key] ||= sent[key]
        Object.assign(sent, NONE)
        free.push(flight)
      },
    }
    return flight
  }
  const free: ReturnType<typeof makeFlight>[] = []
  let current = makeFlight()
  return {
    asked,
    /** The record of the next encoder, before its pass: told once it is submitted, then once it settled. */
    flight: () => (current = free.pop() ?? makeFlight()),
    /** What this pass encodes, taken: asked no more. A view, valid till its encoder settles. */
    take(): Readonly<PoolChange> {
      Object.assign(current.sent, asked)
      Object.assign(asked, NONE)
      return current.sent
    },
  }
}
