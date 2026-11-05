/**
 * The worker of one thread of the compiler's module (`trillion3d-compiler.wasm`, WASI preview 1
 * with threads): it instantiates the module on the shared memory, answers itself the calls that
 * touch nothing shared (`wasiSystem.ts`), hands every other one to the host worker through its
 * mailbox (`mailbox.ts`), and runs the thread — the compiler's `main` for the first one, else the
 * thread `wasi_thread_start` was asked for. Its end, or the trap that ended it, goes to the host.
 */
import { callHost, mailboxOf } from './wasi/mailbox.ts'
import { ERRNO } from './wasi/wasiLayout.ts'
import { wasiSystem } from './wasi/wasiSystem.ts'
import { errorText } from '../../../sdk-core/src/runtime/errorText.ts'

/** What a thread starts with. */
export interface ThreadStart {
  module: WebAssembly.Module
  memory: WebAssembly.Memory
  /** The thread's number: 0 for the module's main, else `thread-spawn`'s answer. */
  thread: number
  /** The argument `wasi_thread_start` hands the thread; none for the main. */
  arg: number | null
  bell: SharedArrayBuffer
  mailbox: SharedArrayBuffer
  /** The monotonic clock's latest time, which every thread shares (`wasiSystem`). */
  clock: SharedArrayBuffer
  args: string[]
  /** The host's calls, each named as its module and name (`wasi.thread-spawn`), in their order. */
  calls: string[]
}

/** How a thread ended: of itself, or by the trap that stopped it. */
export type ThreadEnd = { thread: number; trap?: string }

/** The module's imports for the thread `start` describes. */
function threadImports(start: ThreadStart): WebAssembly.Imports {
  const box = mailboxOf(start.mailbox)
  const bell = new Int32Array(start.bell)
  const local = wasiSystem(() => start.memory.buffer, start.args, start.clock)
  const rank = new Map(start.calls.map((call, k) => [call, k]))
  const imports: Record<string, Record<string, WebAssembly.ImportValue>> = {}
  for (const { module, name, kind } of WebAssembly.Module.imports(start.module)) {
    imports[module] ??= {}
    if (kind === 'memory') {
      imports[module][name] = start.memory
      continue
    }
    const call = rank.get(`${module}.${name}`)
    const own = module === 'wasi_snapshot_preview1' ? local[name] : undefined
    if (own) imports[module][name] = own
    else if (call !== undefined)
      imports[module][name] = (...args: (number | bigint)[]) => callHost(box, bell, call, args)
    else if (module === 'wasi_snapshot_preview1') imports[module][name] = () => ERRNO.NOSYS
    else throw new Error(`the compiler's module asks for ${module}.${name}, which no host gives`)
  }
  return imports
}

/** Runs the thread `start` describes, to its end. */
export function runThread(start: ThreadStart): ThreadEnd {
  try {
    const instance = new WebAssembly.Instance(start.module, threadImports(start))
    const exports = instance.exports as {
      _start(): void
      wasi_thread_start(thread: number, arg: number): void
    }
    if (start.arg === null) exports._start()
    else exports.wasi_thread_start(start.thread, start.arg)
    return { thread: start.thread }
  } catch (error) {
    return { thread: start.thread, trap: errorText(error) }
  }
}
