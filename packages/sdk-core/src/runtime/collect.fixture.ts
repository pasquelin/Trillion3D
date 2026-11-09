// The collector, for the proofs that a value is let go of: one helper, whatever the package.
import { setFlagsFromString } from 'node:v8'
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

/** Bytes allocated per call of `fn`: the median heap growth of 9 runs of `calls` calls after a
 *  warm-up, without a forced collection — the median drops a run a scavenge crossed. A call that
 *  makes one object weighs sixteen bytes at least; one that makes none, under a byte. */
export function bytesPerCall(fn: () => void, calls = 10_000) {
  for (let i = 0; i < 1000; i++) fn()
  const runs: number[] = []
  for (let run = 0; run < 9; run++) {
    const before = process.memoryUsage().heapUsed
    for (let i = 0; i < calls; i++) fn()
    runs.push((process.memoryUsage().heapUsed - before) / calls)
  }
  return runs.sort((a, b) => a - b)[4]
}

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
