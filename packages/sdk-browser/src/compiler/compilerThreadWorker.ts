/** The worker of one thread of the compiler's module: it runs the thread it is sent, tells its
 *  end, and closes (`compilerThread.ts`). A start it cannot read is told as a trap, so the host
 *  ends the run rather than wait for a thread that never runs. */
import type { WorkerScope } from '../session/host/workerScope.ts'
import { runThread, type ThreadEnd, type ThreadStart } from './compilerThread.ts'

const scope = globalThis as unknown as WorkerScope<ThreadStart, ThreadEnd> & { close(): void }

scope.onmessage = ({ data }) => {
  scope.postMessage(runThread(data))
  scope.close()
}
// No thread number was read: a trap ends the run whichever thread it is.
scope.onmessageerror = () => {
  scope.postMessage({ thread: -1, trap: "a thread's start could not be read" })
  scope.close()
}
