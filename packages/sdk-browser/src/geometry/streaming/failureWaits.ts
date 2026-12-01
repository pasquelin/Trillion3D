import { cpuNow } from '../../diagnostic/time/stopwatch.ts'
import { onLinkBack } from '../cluster/connectivity.ts'
import { createHeap } from '../../../../math/src/sequence/heap.ts'

/** What waits: when its wait ends, the wait its server asked (`floor`), and its place in the heap,
 *  −1 out of it. */
type Waiting = { due: number; floor: number; slot: number }

/**
 * The waits of the failed reads (`failures.ts`): one heap on their end and one timer, set for the
 * first; `due` hears each one over, taken out. While one waits, the network is heard
 * (`onLinkBack`: `online`, the page shown again, a connectivity gate that opens): each wait ends
 * now, or once the wait its server asked does (`floor`).
 */
export function createWaits<T extends Waiting>(due: (waiting: T) => void) {
  const waits = createHeap<T>(
    (a, b) => a.due < b.due,
    (waiting, at) => (waiting.slot = at),
  )
  let timer: ReturnType<typeof setTimeout> | undefined,
    armed = Infinity,
    unheard: (() => void) | undefined
  const arm = () => {
    if (waits.size && !unheard) unheard = onLinkBack(back)
    else if (!waits.size && unheard) unheard = void unheard()
    const first = waits.items[0]?.due ?? Infinity
    if (first === armed) return
    clearTimeout(timer)
    armed = first
    if (first < Infinity) timer = setTimeout(wake, Math.max(0, first - cpuNow()))
  }
  const wake = () => {
    armed = Infinity
    const now = cpuNow()
    while (waits.size && waits.items[0].due <= now) due(take(waits.items[0]))
    arm()
  }
  const back = () => {
    const now = cpuNow()
    const all = waits.items.slice()
    waits.clear()
    for (const waiting of all)
      waits.push(Object.assign(waiting, { due: Math.max(now, waiting.floor) }))
    arm()
  }
  const take = (waiting: T) => {
    waits.take(waiting.slot)
    waiting.slot = -1
    return waiting
  }
  return {
    /** `waiting` waits till its `due`, or on to its new one. */
    wait(waiting: T) {
      if (waiting.slot >= 0) waits.settle(waiting.slot)
      else waits.push(waiting)
      arm()
    },
    /** `waiting` waits no more. */
    leave(waiting: T) {
      if (waiting.slot < 0) return
      take(waiting)
      arm()
    },
    clear() {
      waits.clear()
      arm()
    },
  }
}
