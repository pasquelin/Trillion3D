// The collector, for the proofs that a value is let go of and that a run makes nothing, and the
// count of what a run allocates: one helper each, whatever the package. Among the maths, whose
// tests import nothing outside the package (`check:cycles`): every package's proofs read them here
// (`heapGrowth.fixture.ts`, `sdk-core/src/runtime/collect.fixture.ts`).
import { GCProfiler, getHeapStatistics, setFlagsFromString, type GCProfilerResult } from 'node:v8'
import { runInNewContext } from 'node:vm'

/** The collector, called on demand: `--expose-gc` set at run time, then read in a new context. */
export function gcOf() {
  setFlagsFromString('--expose-gc')
  try {
    return runInNewContext('gc') as () => void
  } catch (cause) {
    throw new Error('no collector: this Node exposes no `gc` at run time', { cause })
  }
}

/** Bytes `run` allocates over `runs` calls: what the heap grew by, and what each collection the
 *  calls met freed (`GCProfiler`) — every allocation measure's count, whatever the package. A run
 *  that allocates fills the young space within some calls; the heap's growth alone then reads
 *  what the last scavenge left, not what was made, and where that scavenge falls moves with the
 *  young space's size, which V8 sets by the allocation rate it times: a loaded machine reads
 *  another number for the same code. Read with the collections, the calls count every byte made,
 *  however many collections fell in them. The profiler made and started, the heap is read last,
 *  right before the calls: what the caller's preparation left — its compiles, its first calls,
 *  the profiler — is made before; a collection that falls in the calls frees it too and counts
 *  it, so the measure is a bound above the calls' own bytes, never below. */
export function allocatedBy(run: (i: number) => void, runs: number) {
  const profiler = new GCProfiler()
  profiler.start()
  let collections: GCProfilerResult['statistics'], bytes: number
  // The read made once first, its own work done before the one the calls are counted from.
  getHeapStatistics()
  const before = getHeapStatistics().used_heap_size
  try {
    for (let i = 0; i < runs; i++) run(i)
    bytes = getHeapStatistics().used_heap_size - before
  } finally {
    // Stopped even when a call throws: a profiler left running records every later collection.
    collections = profiler.stop().statistics
  }
  for (const { beforeGC, afterGC } of collections)
    bytes += beforeGC.heapStatistics.usedHeapSize - afterGC.heapStatistics.usedHeapSize
  return bytes
}
