// The processor index of a machine that shares its processor with other work: that work makes a
// piece of a run longer, never shorter, so the index is that of the machine left alone.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runHardwareBenchmark } from './hardwareBenchmark.ts'
import { fakeWorker } from './benchmark.fixture.ts'
import { resultLevels } from '../../../../sdk-core/src/modules/benchmark/benchmarkResult.ts'
import { CPU_METHODS } from '../../../../sdk-core/src/modules/benchmark/hardwareBenchmark.ts'
import { benchmarkResult } from './kit.fixture.ts'

/** The processor index where each run's pieces take `seconds`, by its rank, on a worker's clock of
 *  `step` seconds; the device has no GPU timestamps. */
async function indexOf(seconds: (run: number) => number[], step = 0) {
  const device = {
    features: new Set<string>(),
    queue: { onSubmittedWorkDone: async () => {} },
    destroy() {},
  } as unknown as GPUDevice
  const worker = () => fakeWorker(seconds, false, step) as unknown as Worker
  const run = await runHardwareBenchmark({}, undefined, { worker, device: async () => device })
  return run.result.cpuIndex
}

test('a busy machine that leaves one piece alone reads the index of a free one (#1720)', async () => {
  const free = [0.01, 0.01, 0.01, 0.01]
  // Four pieces out of five lose the processor for a while.
  const busy = (run: number) => free.map((s, k) => ((run + k) % 5 ? s + 0.05 * (k + 1) : s))
  assert.equal(await indexOf(busy), await indexOf(() => free))
})

test('slowed runs mixed with a few right ones read the right index, and keep the shadows (#1720)', async () => {
  const free = [0.01, 0.01, 0.01, 0.01]
  // Two runs of each test's ten are left alone, the others eight times slower.
  const mixed = (run: number) => (run % 5 ? free.map((s) => s * 8) : free)
  const [right, read] = [await indexOf(() => free), await indexOf(mixed)]
  assert.equal(read, right)
  assert.equal(resultLevels(benchmarkResult(read, 200))?.groups.shadows, 'fine')
})

/** The runs of a machine of index `index`, as a clock of `step` seconds reads their pieces; `busy`,
 *  four pieces out of five lose the processor for 40 ms. The pieces, sixteen a run, start anywhere in a
 *  step, and the first ten runs are the first test's. */
function readBy(step: number, index: number, busy: boolean) {
  let at = 0
  return (run: number) => {
    at += 0.0007
    const method = CPU_METHODS[run < 10 ? 0 : 1]
    return Array.from({ length: 16 }, (_, piece) => {
      const from = Math.floor(at / step)
      at += (method.indexTime * 100) / index / 16 + (busy && (run + piece) % 5 ? 0.04 : 0)
      return (Math.floor(at / step) - from) * step
    })
  }
}

/** The level of the shadows on a fast graphics device where the processor's index is `cpu`. */
const shadowsAt = (cpu: number | null) => resultLevels(benchmarkResult(cpu, 200))?.groups.shadows

for (const step of [0.0001, 0.001, 0.0167, 0.1])
  for (const busy of [false, true])
    test(`a clock of ${step * 1000} ms, the machine ${busy ? 'busy' : 'free'}: no index it cannot read switches the shadows off (#1720)`, async () => {
      const fast = await indexOf(readBy(step, 100, busy), step)
      if (step > 0.005) assert.equal(fast, null, 'a step longer than a piece reads none')
      else assert.ok(fast! > (busy ? 70 : 90) && fast! < 101, String(fast))
      assert.notEqual(shadowsAt(fast), 'smooth')
      // A machine slow for good is still told apart where the clock reads it.
      const slow = await indexOf(readBy(step, 10, busy), step)
      if (step > 0.005) assert.equal(slow, null)
      else assert.ok(slow! > 9 && slow! < 10.1, String(slow))
    })
