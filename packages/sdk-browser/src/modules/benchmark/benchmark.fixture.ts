import type { HardwareBenchmarkResult } from '../../../../sdk-core/src/modules/benchmark/benchmarkResult.ts'

/** What an earlier visit found on a machine: indices that give every group `balanced`. */
export const KEPT: HardwareBenchmarkResult = {
  cpuIndex: 40,
  gpuIndex: 30,
  cpuSteps: [],
  gpuSteps: [],
  workScale: 10,
  gpuWorkScale: 10,
  gpuMultiplier: 1,
}

/** The processor tests' worker: each run answered `seconds`, or failed at its first message; where
 *  it `holds`, its first answer waits for `answer` — a measure under way while it holds. */
export function fakeWorker(seconds: number | 'fails', holds = false) {
  let held = () => {}
  const worker = {
    terminated: false,
    posted: 0,
    onmessage: null as ((event: { data: unknown }) => void) | null,
    onerror: null as ((event: { preventDefault(): void }) => void) | null,
    onmessageerror: null as unknown,
    postMessage() {
      const reply = () =>
        seconds === 'fails'
          ? worker.onerror?.({ preventDefault() {} })
          : worker.onmessage?.({ data: { total: seconds } })
      if (worker.posted++ === 0 && holds) held = reply
      else queueMicrotask(reply)
    },
    /** Lets the first answer go, where it holds it. */
    answer: () => held(),
    terminate: () => void (worker.terminated = true),
  }
  return worker
}
