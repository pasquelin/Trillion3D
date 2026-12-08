import v8 from 'node:v8'
import { gcOf } from './collector.fixture.ts'
import { summaryOf } from './scalar/quantile.ts'
import { maxOf, minOf } from './sequence/lists.ts'

/**
 * Bytes a run of a frame's code allocates, as the optimiser compiles it — the engine's measure of
 * a frame that makes no garbage, first the render-scale control's
 * (`sdk-browser/src/frame/scale/scaleControlAlloc*.test.ts`), then every site a frame runs
 * (`docs/engine/rules-across-files.md`). Among the maths, whose tests import nothing outside the
 * package (`check:cycles`): every package's tests read it here. A test file imports it first, in
 * its own process, one kind of path a file: code optimised for one path (GPU times, frame
 * intervals), then run on another, is reoptimised, and the second shows that code's boxes under a
 * loaded machine, not its own path's.
 */
// What the code creates, not what the optimiser may remove: escape analysis off, so an object
// made and dropped within a step is still made. The code the engine settles on, the optimiser's:
// the middle tier (Maglev), which hot code passes through, boxes numbers its own way, and a step
// it still runs while measured counts its boxes, not the code's. Loops replaced while they run
// (OSR) and baseline code are asked of the test's own thread; where the optimiser compiles, the
// engine chooses at its start alone — in the background —, and the measure's warm-up yields to
// the background after each of its runs (`installCompiles`). Set before any step is compiled;
// each test file runs in its own process.
v8.setFlagsFromString('--no-turbo-escape')
v8.setFlagsFromString('--no-maglev')
v8.setFlagsFromString('--no-concurrent-osr')
v8.setFlagsFromString('--no-concurrent-sparkplug')
v8.setFlagsFromString('--allow-natives-syntax')
// The collector, `--expose-gc` set by the one helper (`gcOf`).
const gc = gcOf()
const optimize = new Function(
  'f',
  '%PrepareFunctionForOptimization(f); f(0); f(1); %OptimizeFunctionOnNextCall(f); f(2);',
) as (f: (i: number) => void) => void
/** Marks `f` to be compiled by the optimiser at its next call. */
const prepare = new Function(
  'f',
  '%PrepareFunctionForOptimization(f); %OptimizeFunctionOnNextCall(f);',
) as (f: unknown) => void
/** Waits for the compiles the optimiser runs in the background, then installs the code they made.
 *  The background holds few at once: a compile asked for while its queue is full is refused, and
 *  asked for again later; till then its function goes on in a lower tier, which boxes what the
 *  optimiser's code does not. The warm-up calls this after each of its runs, so the next starts
 *  on an empty queue. */
const installCompiles = new Function(
  '%WaitForBackgroundOptimization(); %FinalizeOptimization();',
) as () => void

/** Runs a measure counts: enough that the heap's own accounting — read at the granularity of its
 *  allocation buffers, a few kilobytes either way on a loaded machine — weighs under a byte a run,
 *  while one object a run weighs sixteen at least. */
export const SAMPLES = 10_000
/** Runs before a measure: enough for the optimiser to take the functions the run calls, as an
 *  engine that ran for some minutes has them. */
const WARM = 30_000

/** Rounds a measure takes, and the middle one: a round may also hold what a lower tier boxes,
 *  which only adds; the median is not that round. A compile asked for while a round runs may
 *  leave its code in a lower tier: the rounds go on until the last `SETTLED` read alike — within
 *  `SETTLE_BYTES` of one another, the heap's own accounting noise —, `MOST_ROUNDS` at most, and
 *  the last `ROUNDS` are read, once. The stop reads the rounds' stability alone, never the bound
 *  the test asserts: a measure is never taken again until it passes. A run that creates an
 *  object a frame weighs sixteen bytes a run at least, settled or not: over `SAMPLES` runs, far
 *  past the heap's noise, which the test's bound of a byte a run sits between. */
const ROUNDS = 5,
  SETTLED = 3,
  MOST_ROUNDS = 25,
  SETTLE_BYTES = 4096
const median = (bytes: number[]) => summaryOf(bytes)!.p50

/** Whether the last `SETTLED` rounds of `bytes` read alike: the code settled. */
export function settled(bytes: readonly number[]) {
  if (bytes.length < ROUNDS) return false
  const last = bytes.slice(-SETTLED)
  return maxOf(last) - minOf(last) <= SETTLE_BYTES
}

/** Bytes `body` allocates over `SAMPLES` runs: what the heap grew by, and what each collection the
 *  runs met freed (`GCProfiler`). A run that allocates fills the young space within a round; the
 *  heap's growth alone then reads what the last scavenge left, not what was made, and where that
 *  scavenge falls moves with the young space's size, which V8 sets by the allocation rate it
 *  times: a loaded machine reads another number for the same code. Read with the collections, a
 *  round counts every byte made, however many fell in it. The profiler made and started, the
 *  heap is read last, right before the runs: what the round's preparation left — its compiles,
 *  its first calls, the profiler — is made before; a collection that falls in the runs frees it
 *  too and counts it, so the measure is a bound above the runs' own bytes, never below, by that
 *  little, which the empty run's measure carries as well. */
function allocatedBy(body: (i: number) => void) {
  const profiler = new v8.GCProfiler()
  profiler.start()
  let collections: v8.GCProfilerResult['statistics'], bytes: number
  const before = v8.getHeapStatistics().used_heap_size
  try {
    for (let i = 0; i < SAMPLES; i++) body(i)
    bytes = v8.getHeapStatistics().used_heap_size - before
  } finally {
    // Stopped even when a run throws: a profiler left running records every later collection.
    collections = profiler.stop().statistics
  }
  for (const { beforeGC, afterGC } of collections)
    bytes += beforeGC.heapStatistics.usedHeapSize - afterGC.heapStatistics.usedHeapSize
  return bytes
}

/** Bytes `run` allocates over `SAMPLES` runs (`allocatedBy`), less an empty run's, each compiled
 *  by the optimiser after a collection — a collection after it would drop code that holds
 *  objects the warm-up left —, with `hot`, the functions it calls, as an engine that ran for a
 *  while has them, and the background's compiles waited for and installed after each warm-up run
 *  (`installCompiles`). `pick`: what the rounds give, their median by default. */
export function grown(
  run: (i: number) => void,
  hot: ((...args: never[]) => unknown)[] = [],
  pick: (bytes: number[]) => number = median,
) {
  const measure = (body: (i: number) => void) => {
    const bytes: number[] = []
    while (bytes.length < MOST_ROUNDS && !settled(bytes)) {
      for (let i = 0; i < WARM; i++) {
        body(i)
        installCompiles()
      }
      gc()
      for (const f of hot) prepare(f)
      optimize(body)
      bytes.push(allocatedBy(body))
    }
    return pick(bytes.slice(-ROUNDS))
  }
  return measure(run) - measure(() => {})
}

// The harness's own first run — its closures compiled, its arrays grown — measured once and
// dropped, so the first measure of a file counts the run's bytes only.
grown(() => {})
