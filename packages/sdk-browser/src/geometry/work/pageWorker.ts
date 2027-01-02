import {
  PAGE_TASK_PROTOCOL,
  type PageTaskRequest,
} from '../../../../sdk-core/src/page/taskContracts.ts'
import { handedOver, runPageTask } from './task.ts'
import { type WorkerScope } from '../../session/host/workerScope.ts'
import { adoptSdkWasm } from '../../wasm/sdkWasm.ts'
import type { PageWorkerGreeting } from './pool.ts'

/**
 * Entry point of the page worker. Platform adapter: this file is loaded only in a module
 * `Worker`, and it contains no decision — it receives a contract message, calls the shared
 * task, and returns its answer with its buffers transferred: the main thread receives the
 * worker's own buffers, never a copy (#982), and the request's back (`handedOver`). Its greeting
 * (`PageWorkerGreeting`) hands it the SDK module the main thread compiled, before its first cut.
 */
const scope = globalThis as unknown as WorkerScope

scope.onmessage = async (event) => {
  const greeting = event.data as PageWorkerGreeting | null
  if (greeting?.sdkWasm) return adoptSdkWasm(greeting.sdkWasm)
  const request = event.data as PageTaskRequest
  if (!request || request.protocol !== PAGE_TASK_PROTOCOL) return
  const { answer, transfer } = await runPageTask(request)
  scope.postMessage(answer, handedOver(request, transfer))
}
