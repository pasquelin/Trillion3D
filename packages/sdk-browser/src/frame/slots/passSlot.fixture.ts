// The ambient occlusion's family swapped for a test's own (`families.ambientOcclusion`, which the pass
// slots read by name, `./run.ts`): its code given at once, behind a gate the test opens, refused a
// number of times first, or never. For the pass slots' tests (`passSlotRun.test.ts`,
// `passSlotArrival.test.ts`).
import { families } from '../../session/host/families.ts'
import { onDemand } from '../../session/host/onDemand.ts'
import type { PassSlotCode } from './passSlot.ts'

/** One turn of the event loop. */
export const turn = () => new Promise<void>((done) => setImmediate(done))

/** The occlusion's family as the test serves it: what `load` resolves to once the gate is open,
 *  `refusals` loads refused first; `open` opens the gate, `restore` puts the engine's family back. */
export function servedOcclusion(
  code: () => Promise<{ passSlot: PassSlotCode }>,
  refusals = 0,
) {
  let open = () => {}
  const opened = new Promise<void>((resolve) => (open = resolve))
  let tries = 0,
    asked = 0,
    told = 0
  const kept = families.ambientOcclusion
  const demand = onDemand(
    'ambient occlusion',
    async () => {
      asked++
      await opened
      if (tries++ < refusals) throw new Error('the code was not served')
      return code()
    },
    () => void told++,
  )
  families.ambientOcclusion = demand as unknown as typeof kept
  return {
    demand,
    open,
    /** The loads asked so far, refused ones included. */
    tries: () => tries,
    /** The loads begun, those still behind the gate included. */
    asked: () => asked,
    /** The rounds refused so far, each told once (`onDemand`'s `refused`). */
    refusals: () => told,
    restore: () => void (families.ambientOcclusion = kept),
  }
}
