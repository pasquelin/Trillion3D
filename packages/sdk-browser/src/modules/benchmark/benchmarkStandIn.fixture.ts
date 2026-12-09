// The benchmark family stood in for a world's tests, and the levels a world's quality groups hold.
import type { TestContext } from 'node:test'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { QUALITY_GROUPS } from '../../../../sdk-core/src/runtime/renderSettings.ts'
import { families } from '../../session/host/families.ts'
import type { runHardwareBenchmark } from './hardwareBenchmark.ts'

/** What a run of the benchmark answers. */
type Found = Awaited<ReturnType<typeof runHardwareBenchmark>>

/** The benchmark family's stand-in for the test `t`, its loads counted: a run answers `found`, at
 *  once, or, while `held.on` (`holds` at first), once `ended` resolves — at its test's end at the
 *  latest: a run held past its test would hold every measure of the tests after it. */
export function benchmarkStandIn(t: TestContext, found: Found, holds: boolean) {
  const ended = createDeferred<void>()
  t.after(() => ended.resolve())
  const held = { on: holds }
  const run: typeof runHardwareBenchmark = async (_options, signal) => {
    if (held.on) await ended.promise
    signal?.throwIfAborted()
    return found
  }
  const loads = t.mock.method(families.benchmark, 'load', async () => ({
    runHardwareBenchmark: run,
  }))
  return { ended, loads, held }
}

/** The distinct levels of `world`'s quality groups. */
export const levelsOf = (world: {
  quality: { get(group: (typeof QUALITY_GROUPS)[number]): unknown }
}) => new Set(QUALITY_GROUPS.map((group) => world.quality.get(group)))
