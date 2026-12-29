import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import type { ReferenceStand } from './referenceStand.ts'

/** The longest delay a timer takes (2^31 − 1 ms, about 24.8 days): a longer one fires at once. */
const LONGEST_TIMER = 2 ** 31 - 1

/** The bound a capture's frames wait for their readbacks within: the time it ends at on the
 *  capture's clock (`ReferenceInputs.now`), the hold's or the samples', and the refusal past it. */
export type Bound = { endsAt: number; late(): EngineError }

/**
 * Every readback the frames drawn so far sent home (`ReferenceStand.landed`), within `bound` from
 * `now`, the capture's clock as last read (no read of its own; the timer held to `LONGEST_TIMER`):
 * past it, refused by name (`Bound.late`) — a readback that never lands holds no capture — and the
 * wait stopped, landed or refused, so none goes on past it. Waited for
 * after each frame the capture draws, of the hold or a sample, and after each settle: the next
 * frame reads all their answers, whenever the machine's load let them land, so a reference takes
 * the same path each time it is drawn (#1573).
 */
export async function landedWithin(stand: ReferenceStand, bound: Bound, now: number) {
  const stop = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(bound.late()), clamp(bound.endsAt - now, 0, LONGEST_TIMER))
  })
  try {
    await Promise.race([stand.landed(stop.signal), late])
  } finally {
    clearTimeout(timer)
    stop.abort()
  }
}
