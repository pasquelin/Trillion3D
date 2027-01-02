import {
  clockStep,
  runCpuMethod,
} from '../../../../sdk-core/src/modules/benchmark/benchmarkProcessor.ts'
import type { WorkerScope } from '../../session/host/workerScope.ts'

/** What a run answers: its pieces' times, and the step of the clock that read them. */
export type CpuRun = { pieces: number[]; step: number }

/**
 * Entry point of the hardware benchmark's worker (`hardwareBenchmark.ts`): each message names a
 * processor test, run once, its pieces timed here, off the page's thread; the answer is their times,
 * with the step of this thread's clock, read once.
 */
const scope = globalThis as unknown as WorkerScope<number, CpuRun>

const now = () => performance.now()
let step: number | undefined

scope.onmessage = (event) => {
  step ??= clockStep(now)
  scope.postMessage({ pieces: runCpuMethod(event.data, now).pieces, step })
}
