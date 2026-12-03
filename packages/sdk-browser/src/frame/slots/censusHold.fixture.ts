// What a census holds still and hears while it runs: the engine's CPU clock, stood at one time, and the
// code families a session asks. Read by the census's runs (`censusScene`, `censusOcclusion`) and its
// proofs (`censusHold.test.ts`).
import { families } from '../../session/host/families.ts'

/** The engine's CPU clock (`performance.now`) held at `at` until the returned call puts it back: a
 *  frame whose words hold a time (the graphs' clocks, the exposure's adaptation, the stamps) writes
 *  the same bytes at every run. */
export function stillClock(at = 1000) {
  const own = Object.getOwnPropertyDescriptor(performance, 'now')
  Object.defineProperty(performance, 'now', { value: () => at, configurable: true, writable: true })
  return () => {
    if (own) Object.defineProperty(performance, 'now', own)
    else Reflect.deleteProperty(performance, 'now')
  }
}

/** A code family as the census hears it ask (`session/host/onDemand.ts`). */
type Demand = { get(): unknown; load(): Promise<unknown> }

/** Hears every ask of a family of `table` (`get` and `load`) until `restore`: `names` lists the
 *  families asked, sorted, whatever had arrived before. */
export function trackFamilies(table: Readonly<Record<string, Demand>> = families) {
  const asked = new Set<string>()
  const kept: (() => void)[] = []
  for (const [name, demand] of Object.entries(table)) {
    const { get, load } = demand
    demand.get = () => (asked.add(name), get.call(demand))
    demand.load = () => (asked.add(name), load.call(demand))
    kept.push(() => Object.assign(demand, { get, load }))
  }
  return {
    names: () => [...asked].sort(),
    restore: () => kept.forEach((put) => put()),
  }
}
