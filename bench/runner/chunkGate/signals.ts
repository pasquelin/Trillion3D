// Every signal the chunk gate proof's own process sends (`chunkGate.ts`), said with where it came
// from: `process.kill` and a child process's `kill`, wrapped before anything is launched. A browser
// that ends on a signal none of these lines names got it from outside this process.
import { ChildProcess } from 'node:child_process'

/** The lines of the stack said with each signal: enough to name its caller. */
const STACK_LINES = 10

/** Where a signal was sent from: the stack of the call, its first line — the wrapper's — left out. */
const caller = () =>
  (new Error().stack ?? '')
    .split('\n')
    .slice(2, 2 + STACK_LINES)
    .join('\n')

/** Wraps `process.kill` and `ChildProcess.prototype.kill` so each signal sent is told to `log` with
 *  its target and its caller, then sent as it would have been. */
export function traceSignals(log: (line: string) => void) {
  const kill = process.kill.bind(process)
  process.kill = (pid: number, signal?: string | number) => {
    log(`process.kill(${pid}, ${signal ?? 'SIGTERM'}) from\n${caller()}`)
    return kill(pid, signal)
  }
  const childKill = ChildProcess.prototype.kill
  ChildProcess.prototype.kill = function (this: ChildProcess, signal?: NodeJS.Signals | number) {
    log(`child ${this.pid} .kill(${signal ?? 'SIGTERM'}) from\n${caller()}`)
    return childKill.call(this, signal)
  }
}
