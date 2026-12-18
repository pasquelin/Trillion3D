import { allocatedBy } from '../../../packages/math/src/collector.fixture.ts'

/** Bytes allocated per call of `fn`: the median of 9 runs of `calls` calls after `warm` calls that
 *  make the code hot (`allocPerCall`, without a forced collection), each run's bytes counted with
 *  what the collections it met freed (`allocatedBy`): a scavenge in a run lowers no reading. */
export function bytesPerCall(fn: () => void, calls = 10_000, warm = 1000) {
  for (let i = 0; i < warm; i++) fn()
  const runs: number[] = []
  for (let run = 0; run < 9; run++) runs.push(allocatedBy(fn, calls) / calls)
  return runs.sort((a, b) => a - b)[4]!
}
