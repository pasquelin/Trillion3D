/** Bytes allocated per call of `fn`: the median heap growth of 9 runs of 10,000 calls
 *  (`allocPerCall`, without a forced collection; the median drops a run a scavenge crossed). */
export function bytesPerCall(fn: () => void, calls = 10_000) {
  for (let i = 0; i < 1000; i++) fn()
  const runs: number[] = []
  for (let run = 0; run < 9; run++) {
    const before = process.memoryUsage().heapUsed
    for (let i = 0; i < calls; i++) fn()
    runs.push((process.memoryUsage().heapUsed - before) / calls)
  }
  return runs.sort((a, b) => a - b)[4]!
}
