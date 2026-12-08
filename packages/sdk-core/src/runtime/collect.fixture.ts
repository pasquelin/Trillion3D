// The collector's proofs that a value is let go of and of what a path run each frame allocates, one
// helper each, whatever the package; the collector itself (`gcOf`) read in the maths, whose tests
// import nothing outside the package, and handed on from here.
import { PerformanceObserver } from 'node:perf_hooks'
import { allocatedBy, gcOf } from '../../../math/src/collector.fixture.ts'
import { minOf } from '../../../math/src/sequence/lists.ts'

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

/** Rounds a measure goes on past its first ones until the last two read alike, and how far
 *  apart two rounds that read alike lie, in bytes: the heap's own accounting noise. */
const MOST_ROUNDS = 20,
  ALIKE = 1024

/** The least bytes a round of `measured` calls of `run` allocates (`allocatedBy`), each round after
 *  `warm` calls and a collection: what a path run each frame allocates, every byte of a round
 *  counted, a collection in it or not. A round counts once the optimiser settled: the rounds go
 *  on past the first `rounds` until the last two read alike — within `ALIKE` bytes —,
 *  `MOST_ROUNDS` at most; a round it was still compiling in only adds, and the least is read.
 *  The stop reads the rounds alone, never the bound a test asserts. */
export function leastHeapGrowth(run: () => void, measured = 10_000, warm = 20_000, rounds = 5) {
  collector ??= gcOf()
  const read: number[] = []
  const settled = () =>
    read.length >= rounds && Math.abs(read[read.length - 1] - read[read.length - 2]) <= ALIKE
  while (read.length < MOST_ROUNDS && !settled()) {
    for (let at = 0; at < warm; at++) run()
    collector()
    read.push(allocatedBy(run, measured))
  }
  return minOf(read)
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
