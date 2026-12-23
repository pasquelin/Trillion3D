import { runCpuMethod } from '../../../../sdk-core/src/modules/benchmark/benchmarkProcessor.ts'
import type { WorkerScope } from '../../session/host/workerScope.ts'

/**
 * Entry point of the hardware benchmark's worker (`hardwareBenchmark.ts`): each message names a
 * processor test, run once, its pieces timed here, off the page's thread; the answer is their times.
 */
const scope = globalThis as unknown as WorkerScope<number, ReturnType<typeof runCpuMethod>>

scope.onmessage = (event) => scope.postMessage(runCpuMethod(event.data, () => performance.now()))
