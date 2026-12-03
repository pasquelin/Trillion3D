/**
 * The host worker of a compilation in the page (`compilerHost.ts`): it runs the job it is sent,
 * each thread of the module in a worker of its own, tells the page the module's output and error
 * text as they are written and, at the end, the exit and the files, moved rather than copied
 * where they can be. A job it cannot read is told as a stop, never left unanswered.
 */
import { besideModule, startModuleWorker } from '../session/host/besideModule.ts'
import type { WorkerScope } from '../session/host/workerScope.ts'
import { runCompilerHost, TRAPPED, type HostEnd, type HostJob } from './compilerHost.ts'
import type { ThreadEnd } from './compilerThread.ts'
import { trimmed } from './trimmed.ts'

/** What the page sends: the job, then the module's input lines (`null` ends it). */
export type HostIn = { type: 'compile'; job: HostJob } | { type: 'input'; line: string | null }
/** What the host tells the page: the text of a stream, then the end. */
export type HostOut = { type: 'output'; fd: 1 | 2; text: string } | { type: 'end'; end: HostEnd }

const scope = globalThis as unknown as WorkerScope<HostIn, HostOut>
const threadWorker = besideModule('compilerThreadWorker', import.meta.url)
let running: ReturnType<typeof runCompilerHost> | null = null

/** The run told ended by `trap`, no file handed over. */
const stopped = (trap: string) =>
  scope.postMessage({ type: 'end', end: { exit: TRAPPED, files: new Map(), trap } })

// The run a job starts is returned, a promise settled once its end is told, handed over or not: a
// browser ignores it; the bench's worker answers its rest ask once it settled
// (`bench/kit/workerBoot.ts`), so no frame begins while a compilation the page waits on runs.
scope.onmessage = ({ data }) => {
  if (data.type === 'input') {
    running?.input(data.line)
    return
  }
  running = runCompilerHost(data.job, {
    startThread(start, ended) {
      const worker = startModuleWorker(threadWorker)
      worker.onmessage = ({ data: end }: MessageEvent<ThreadEnd>) => ended(end)
      worker.onerror = (event) => {
        event.preventDefault()
        ended({ thread: start.thread, trap: event.message || "a thread's worker failed to start" })
      }
      worker.postMessage(start)
      return worker
    },
    output: (fd, text) => {
      if (text) scope.postMessage({ type: 'output', fd, text })
    },
  })
  // An end that cannot be handed over is told as a stop, never left unsaid.
  return running.done
    .then((end) => {
      const files = trimmed(end.files)
      const moved = new Set([...files.values()].map((bytes) => bytes.buffer as ArrayBuffer))
      scope.postMessage({ type: 'end', end: { ...end, files } }, [...moved])
    })
    .catch((error: unknown) => stopped(`the host could not hand the end over: ${String(error)}`))
}
scope.onmessageerror = () => stopped("the compilation's job could not be read")
