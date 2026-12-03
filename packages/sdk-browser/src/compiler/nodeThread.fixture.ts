/** A thread of the compiler's module in a Node worker, as `compilerThreadWorker.ts` runs one in a
 *  page: the host's tests start it through `worker_threads`. */
import { parentPort } from 'node:worker_threads'
import { runThread, type ThreadStart } from './compilerThread.ts'

parentPort?.once('message', (start: ThreadStart) => {
  parentPort?.postMessage(runThread(start))
})
