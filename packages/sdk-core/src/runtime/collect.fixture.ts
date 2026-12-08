// The collector's proofs that a value is let go of and of what a path run each frame allocates, one
// helper each, whatever the package; the collector itself (`gcOf`) read in the maths, whose tests
// import nothing outside the package, and handed on from here.
import { PerformanceObserver } from 'node:perf_hooks'
import { getHeapStatistics } from 'node:v8'
import { allocatedBy, gcOf } from '../../../math/src/collector.fixture.ts'

export { allocatedBy, gcOf }

/** The collector `collectUntil` calls, read once. */
let collector: (() => void) | undefined

/** Collects until `gone` reads true, `turns` times at most, each in a turn of the event loop of
 *  its own — `ms` apart, for a proof that waits on the finalizers, which the platform runs as a
 *  task of their own —: an incremental collection may keep a value one cycle more, and a `WeakRef`
 *  read keeps its target to the end of the turn that read it — so each turn collects before it
 *  reads. Whether it read true. */
export async function collectUntil(gone: () => boolean, turns = 20, ms = 0) {
  collector ??= gcOf()
  const gc = collector
  for (let turn = 0; turn < turns; turn++) {
    await new Promise((resolve) => (ms ? setTimeout(resolve, ms) : setImmediate(resolve)))
    gc()
    if (gone()) return true
  }
  return false
}

/** The least the heap grew over `rounds` rounds of `measured` calls of `run`, each after `warm`
 *  calls and a collection: what a path run each frame allocates, the noise of a collection that
 *  falls inside a round taken out by the least. */
export function leastHeapGrowth(run: () => void, measured = 10_000, warm = 20_000, rounds = 5) {
  collector ??= gcOf()
  let least = Infinity
  for (let round = 0; round < rounds; round++) {
    for (let at = 0; at < warm; at++) run()
    collector()
    const before = getHeapStatistics().used_heap_size
    for (let at = 0; at < measured; at++) run()
    least = Math.min(least, getHeapStatistics().used_heap_size - before)
  }
  return least
}

/** The bytes the heap grew by over `frames` runs of `frame`, and the collections that started while
 *  they ran. The garbage before is collected first: a collection left due, or one the heap's own
 *  idle work starts while the observer waits, is no allocation of the frames. */
export async function allocatedOver(frame: () => void, frames: number) {
  gcOf()()
  let collections = 0,
    start = Infinity,
    end = -Infinity
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries())
      if (entry.startTime >= start && entry.startTime <= end) collections++
  })
  observer.observe({ entryTypes: ['gc'] })
  const before = process.memoryUsage().heapUsed
  start = performance.now()
  for (let k = 0; k < frames; k++) frame()
  end = performance.now()
  const grown = process.memoryUsage().heapUsed - before
  await new Promise((resolve) => setTimeout(resolve, 50))
  observer.disconnect()
  return { grown, collections }
}
