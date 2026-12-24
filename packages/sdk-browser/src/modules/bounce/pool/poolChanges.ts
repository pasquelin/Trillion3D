/** What a pool's pass is told: the lights changed (`restart`), the cache is discarded (`discard`, a full update), what the traces read
 *  moved with no restart said (`inputs`). */
export type PoolChange = { restart: boolean; discard: boolean; inputs: boolean }

const NONE: Readonly<PoolChange> = { restart: false, discard: false, inputs: false }
const KEYS = Object.keys(NONE) as (keyof PoolChange)[]

/**
 * WHAT A POOL'S NEXT PASS IS TOLD (#1598): `asked` since the last pass — the first a full update —, taken whole by the pass that encodes
 * them (`take`), and asked again where the encoder that carried that pass is dropped (`dropped`): it never ran, so no probe was traced
 * since. An encoder submitted keeps what it took (`submitted`).
 */
export function createPoolChanges() {
  const asked: PoolChange = { ...NONE, discard: true },
    sent: PoolChange = { ...NONE }
  return {
    asked,
    /** What this pass encodes, taken: asked no more. A view, valid till the next call. */
    take() {
      Object.assign(sent, asked)
      Object.assign(asked, NONE)
      return sent
    },
    /** The encoder that carried the pass submitted. */
    submitted() {
      Object.assign(sent, NONE)
    },
    /** The encoder that carried the pass dropped: what it took asked again. */
    dropped() {
      for (const key of KEYS) asked[key] ||= sent[key]
      Object.assign(sent, NONE)
    },
  }
}
