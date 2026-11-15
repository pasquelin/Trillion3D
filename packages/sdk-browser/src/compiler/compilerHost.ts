/**
 * One compilation in the page, as the host worker runs it: the compiler's module — the native
 * compiler built for WASI preview 1 with threads — on a shared memory, its files a tree in memory
 * (`wasi/memoryFiles.ts`), each of its threads a worker (`compilerThread.ts`) whose calls the host
 * serves (`wasi/mailbox.ts`): the files (`wasi/wasiFiles.ts`), the threads it starts, its exit and
 * its GPU (`wasi/gpuHost.ts`). Its command line is the native one; its two output streams go to the
 * page as they are written, which reads them as the Node adapter reads a process's
 * (`compilerStreams`); its input is fed the cancel lines. The host never blocks: it waits on its
 * bell and on the device's promises.
 */
import { createDeferred } from '../../../sdk-core/src/runtime/deferred.ts'
import { gpuHost, type GpuCall, type GpuServed } from './wasi/gpuHost.ts'
import {
  MAILBOX_BYTES,
  mailboxOf,
  serveMailboxes,
  type Call,
  type Mailbox,
} from './wasi/mailbox.ts'
import { createMemoryFiles, listFiles, putFile, type MemoryFiles } from './wasi/memoryFiles.ts'
import { hostStreams } from './wasi/hostStreams.ts'
import { wasiFiles } from './wasi/wasiFiles.ts'
import { ERRNO } from './wasi/wasiLayout.ts'
import { wasiNow } from './wasi/wasiSystem.ts'
import type { ThreadEnd, ThreadStart } from './compilerThread.ts'
import { errorText } from '../../../sdk-core/src/runtime/errorText.ts'
import { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import { madeAt } from '../../../sdk-core/src/contracts/allocation.ts'
import { PAGE_BYTES } from './wasmLimits.ts'

/** What a compilation is given. */
export interface HostJob {
  /** The compiler's module, compiled, and the pages the memory made for the job starts and ends
   *  at: the module's start, an end that follows the job's budget (`jobMemory`). */
  module: WebAssembly.Module
  memory: { initial: number; maximum: number }
  /** The command line after the program's name. */
  args: string[]
  /** The files placed before the run: each folder's, by absolute folder and their path from it. */
  inputs: { folder: string; files: ReadonlyMap<string, Uint8Array> }[]
  /** The folder whose files are handed back after it. */
  output: string
}

/** How a compilation ended: its exit code, the files under the output folder, the trap that
 *  stopped a thread, if one did, and the bytes its memory had reached; or why it never ran — its
 *  inputs could not be placed (`refused`), the browser refused it its memory (`memoryRefused`, the
 *  bytes it asked). */
export interface HostEnd {
  exit: number
  files: Map<string, Uint8Array>
  trap?: string
  memoryBytes?: number
  refused?: string
  memoryRefused?: number
}

/** What the host needs of its page: a worker per thread, and where the output streams go. */
export interface HostPort {
  startThread(start: ThreadStart, ended: (end: ThreadEnd) => void): { terminate(): void }
  /** Text the module wrote out (descriptor 1) or as errors (descriptor 2). */
  output(fd: 1 | 2, text: string): void
}

/** The exit of a module a thread's trap stopped, a shell's for an abort. */
export const TRAPPED = 134

/** A call the host serves: its import's module and name, the call, and what it answers when it
 *  throws or its promise rejects. */
type Served = [name: string, call: GpuCall, failure: number]

/** The calls the host serves, in the order the threads number them: the files', the GPU's, the
 *  exit and the start of a thread. */
function servedCalls(
  files: Record<string, Call>,
  gpu: Record<string, GpuServed>,
  { exit, spawn }: { exit: (code: number) => void; spawn: (arg: number) => number },
): Served[] {
  return [
    ...Object.entries(files).map(([name, call]): Served => [
      `wasi_snapshot_preview1.${name}`,
      (args) => call(...args),
      ERRNO.IO,
    ]),
    ...Object.entries(gpu).map(([name, { call, failure }]): Served => [
      `trillion3d_gpu.${name}`,
      call,
      failure,
    ]),
    // The exit ends every thread, the caller's too: its call is never answered.
    [
      'wasi_snapshot_preview1.proc_exit',
      ([code]) => (exit(Number(code)), new Promise(() => {})),
      ERRNO.IO,
    ],
    // A thread that cannot start is a negative answer, which the module's `pthread_create` refuses.
    ['wasi.thread-spawn', ([arg]) => spawn(Number(arg)), -ERRNO.AGAIN],
  ]
}

/** The tree `inputs` fill: why one of their files cannot be placed, else the tree. A file over a
 *  shared memory, which came uncopied, is copied: the module writes its own files, never the
 *  page's. */
function inputTree(inputs: HostJob['inputs']) {
  const tree = createMemoryFiles(wasiNow)
  for (const { folder, files } of inputs)
    for (const [path, bytes] of files) {
      const own = bytes.buffer instanceof ArrayBuffer ? bytes : bytes.slice()
      const refused = putFile(tree, folder, path, own)
      if (refused) return refused
    }
  return tree
}

/** A run that ends before its module starts, as `why` says. */
const neverRun = (why: Pick<HostEnd, 'refused' | 'memoryRefused'>) => ({
  done: Promise.resolve<HostEnd>({ exit: TRAPPED, files: new Map(), ...why }),
  input: (_line: string | null) => {},
})

/** The shared memory `job` runs in, made through the engine's door to its stores (`madeAt`): a
 *  shared memory reserves its maximum at once, the bytes it asks, and a renderer runs out of
 *  address space. Where the browser refuses them, the bytes refused; a maximum no store may ask
 *  is the engine's defect, thrown. */
function jobMemoryOf({ memory: { initial, maximum } }: HostJob) {
  const made = () => new WebAssembly.Memory({ initial, maximum, shared: true })
  try {
    return madeAt("The compilation's memory", maximum, PAGE_BYTES, made)
  } catch (error) {
    if (!(error instanceof EngineError && error.code === 'MEMORY_REFUSED')) throw error
    return maximum * PAGE_BYTES
  }
}

/**
 * Runs `job` through `port`. Settles once the module exits — its main returns, a thread calls
 * `proc_exit` or one traps —, every thread then stopped, or at once when its inputs cannot be
 * placed or the browser refuses it its memory; `input` feeds the module's input.
 */
export function runCompilerHost(job: HostJob, port: HostPort) {
  const tree = inputTree(job.inputs)
  if (typeof tree === 'string') return neverRun({ refused: tree })
  const memory = jobMemoryOf(job)
  if (typeof memory === 'number') return neverRun({ memoryRefused: memory })
  return runModule(job, tree, memory, port)
}

/** `job`'s module run on the files of `tree`, in `memory` (`runCompilerHost`). */
function runModule(job: HostJob, tree: MemoryFiles, memory: WebAssembly.Memory, port: HostPort) {
  const io = hostStreams(port.output)
  const bell = new SharedArrayBuffer(4)
  const clock = new SharedArrayBuffer(8)
  const boxes = new Map<number, Mailbox>()
  const workers: { terminate(): void }[] = []
  const ended = createDeferred<HostEnd>()
  let nextThread = 1
  let stopped = false
  const finish = (exit: number, trap?: string) => {
    if (stopped) return
    stopped = true
    serving.stop()
    for (const worker of workers) worker.terminate()
    io.end()
    const files = listFiles(tree, job.output)
    const memoryBytes = memory.buffer.byteLength
    ended.resolve({ exit, files, memoryBytes, ...(trap === undefined ? {} : { trap }) })
  }
  const served = servedCalls(
    wasiFiles(tree, () => memory.buffer, io.streams),
    gpuHost(() => memory.buffer),
    {
      exit: finish,
      spawn: (arg) => (start(nextThread, arg), nextThread++),
    },
  )
  const args = ['trillion3d-compiler', ...job.args]
  const calls = served.map(([name]) => name)
  const shared = { module: job.module, memory, bell, clock, args, calls }
  function start(thread: number, arg: number | null) {
    const mailbox = new SharedArrayBuffer(MAILBOX_BYTES)
    const begun: ThreadStart = { ...shared, thread, arg, mailbox }
    workers.push(
      port.startThread(begun, (end) => {
        if (end.trap !== undefined) finish(TRAPPED, end.trap)
        else if (end.thread === 0) finish(0)
        else boxes.delete(end.thread)
      }),
    )
    // Its calls are served from the host's next turn on, the thread started or not.
    boxes.set(thread, mailboxOf(mailbox))
  }
  const serve = (call: number, args: (number | bigint)[], thread: number) =>
    served[call][1](args, thread)
  const serving = serveMailboxes(new Int32Array(bell), boxes, serve, (call) => served[call][2])
  // A host that stops serving ends the run: no thread would ever be answered again.
  serving.served.catch((error: unknown) =>
    finish(TRAPPED, `the host stopped serving: ${errorText(error)}`),
  )
  start(0, null)
  return { done: ended.promise, input: io.input }
}
