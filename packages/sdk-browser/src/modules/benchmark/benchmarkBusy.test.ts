// The processor index of a machine that shares its processor with other work: that work makes a
// piece of a run longer, never shorter, so the index is that of the machine left alone.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runHardwareBenchmark } from './hardwareBenchmark.ts'
import { fakeWorker } from './benchmark.fixture.ts'
import { resultLevels } from '../../../../sdk-core/src/modules/benchmark/benchmarkResult.ts'
import { benchmarkResult } from './kit.fixture.ts'

/** The processor index where each run's pieces take `seconds`, by its rank; the device has no GPU
 *  timestamps. */
async function indexOf(seconds: (run: number) => number[]) {
  const device = {
    features: new Set<string>(),
    queue: { onSubmittedWorkDone: async () => {} },
    destroy() {},
  } as unknown as GPUDevice
  const worker = () => fakeWorker(seconds) as unknown as Worker
  const run = await runHardwareBenchmark({}, undefined, { worker, device: async () => device })
  return run.result.cpuIndex
}

test('a busy machine that leaves one piece alone reads the index of a free one (#1720)', async () => {
  const free = [0.01, 0.01, 0.01, 0.01]
  // Four pieces out of five lose the processor for a while; a coarse clock reads one as nothing.
  const busy = (run: number) => free.map((s, k) => ((run + k) % 5 ? s + 0.05 * (k + 1) : s))
  assert.equal(await indexOf(busy), await indexOf(() => free))
  assert.equal(await indexOf(() => [0, 0.01, 0.01, 0.01]), await indexOf(() => free))
})

test('slowed runs mixed with a few right ones read the right index, and keep the shadows (#1720)', async () => {
  const free = [0.01, 0.01, 0.01, 0.01]
  // Two runs of each test's ten are left alone, the others eight times slower.
  const mixed = (run: number) => (run % 5 ? free.map((s) => s * 8) : free)
  const [right, read] = [await indexOf(() => free), await indexOf(mixed)]
  assert.equal(read, right)
  assert.notEqual(resultLevels(benchmarkResult(read, 200)).groups.shadows, 'smooth')
})
