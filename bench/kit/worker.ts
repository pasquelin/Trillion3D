// The browser's module `Worker` over Node's threads: the engine starts its physics, animation and
// page workers with `new Worker(url, { type: 'module' })` (`host/besideModule.ts`), unchanged here.
// The bench can wait for them all to be at rest (`settleWorkers`), which each worker says itself:
// it answers the bench's ask once the messages posted before it were handled and the promises
// their `onmessage` returned settled (`workerBoot.ts`). A thread this machine has not served yet
// owes its answer as one still working, whatever time it spent: a frame then never starts while
// a worker owes the last one an answer, whatever this machine's speed and load. Work its
// `onmessage` does not return — a timer, a thread of its own, a listener's — is not waited for.
import { Worker as Thread } from 'node:worker_threads'
import { createDeferred } from '../../packages/sdk-core/src/runtime/deferred.ts'
import { readCounter } from './fileFetch.ts'

/** The workers alive on this thread. */
const live = new Set<NodeWorker>()

const BOOT = new URL('./workerBoot.ts', import.meta.url)

/** The key of the bench's rest ask, numbered (`NodeWorker.rest`): a worker's envelope sends it back
 *  in its turn among the messages (`workerBoot.ts`), never handed to the page. */
const REST = 'benchRestAsk'

/** Whether `data` is a rest ask, or its answer: the same message, sent back. */
export const isRestAsk = (data: unknown): data is { [REST]: number } =>
  typeof data === 'object' && data !== null && REST in data

/** The messages exchanged with this thread's workers and the workers started, ever: their
 *  activity, a count that only grows. */
let exchanged = 0

/** An event of a worker's port: `data` for a message, `error` for a failure. */
export class PortEvent extends Event {
  readonly data: unknown
  readonly error: unknown
  constructor(type: string, data?: unknown, error?: unknown) {
    super(type)
    this.data = data
    this.error = error
  }
  get message() {
    return this.error instanceof Error ? this.error.message : String(this.error)
  }
}

/** One module worker on a Node thread, as the page's `Worker` answers. */
export class NodeWorker extends EventTarget {
  onmessage: ((event: PortEvent) => void) | null = null
  onerror: ((event: PortEvent) => void) | null = null
  onmessageerror: ((event: PortEvent) => void) | null = null
  readonly #thread: Thread
  /** The rest asks sent to the worker, and the last it answered (`rest`). */
  #asked = 0
  #answered = 0
  /** Settles at the worker's next answer to a rest ask, or at its end. */
  #answer = createDeferred<void>()

  constructor(url: URL | string) {
    super()
    const search = globalThis.location?.search ?? ''
    // Its file reads count on this thread's counter (`fileFetch.ts`): a frame waits for them too.
    const reads = readCounter()
    this.#thread = new Thread(BOOT, { workerData: { url: String(url), search, reads } })
    live.add(this)
    exchanged++
    this.#thread.on('exit', () => this.#end())
    this.#thread.on('message', (data) => {
      if (isRestAsk(data)) this.#heard(data[REST])
      else {
        exchanged++
        this.#emit(new PortEvent('message', data))
      }
    })
    this.#thread.on('messageerror', (error) =>
      this.#emit(new PortEvent('messageerror', null, error)),
    )
    this.#thread.on('error', (error) => {
      // A page that misses its worker's error waits for ever: the bench says it.
      console.error(`BENCH_WORKER: ${String(url)}: ${error instanceof Error ? error.stack : error}`)
      this.#emit(new PortEvent('error', null, error))
    })
  }

  #emit(event: PortEvent) {
    const handler =
      event.type === 'message'
        ? this.onmessage
        : event.type === 'error'
          ? this.onerror
          : this.onmessageerror
    handler?.call(this, event)
    this.dispatchEvent(event)
  }

  postMessage(data: unknown, transfer?: Transferable[] | { transfer?: Transferable[] }) {
    const list = Array.isArray(transfer) ? transfer : transfer?.transfer
    exchanged++
    this.#thread.postMessage(data, list as never)
  }

  /** Resolves once the worker handled every message posted to it before the call, and the work
   *  their handlers' promises left: it says so itself, answering a rest ask after them
   *  (`workerBoot.ts`). A worker that ended owes nothing. */
  async rest() {
    if (!live.has(this)) return
    const ask = ++this.#asked
    this.#thread.postMessage({ [REST]: ask })
    while (this.#answered < ask && live.has(this)) await this.#answer.promise
  }

  /** `ask` answered, and every ask before it with it. */
  #heard(ask: number) {
    this.#answered = Math.max(this.#answered, ask)
    this.#wake()
  }

  /** Wakes the waits on the worker's answers. */
  #wake() {
    const { resolve } = this.#answer
    this.#answer = createDeferred()
    resolve()
  }

  /** The worker's end: an ended worker owes nothing. */
  #end() {
    live.delete(this)
    this.#wake()
  }

  terminate() {
    this.#end()
    void this.#thread.terminate()
  }
}

/** The activity of this thread's workers: the messages exchanged with them and the workers
 *  started. Two equal readings: none moved between them. */
export const workerActivity = () => exchanged

/** One rest ask to every live worker: true once each answered or ended. */
const askAll = () => Promise.all([...live].map((worker) => worker.rest())).then(() => true)

/**
 * Waits until every worker this thread started is at rest — each answered a rest ask, with no
 * message exchanged nor worker started while they did — or `maxMs` passed: the workers say it
 * themselves (`NodeWorker.rest`), whatever time they spent or this machine gave them. Resolves to
 * the time waited, ms. `whole`: a deterministic play's wait (#1598), which a worker not at rest by
 * `maxMs` ends by name (`BENCH_WORKERS`) rather than let it answer inside a frame on a slow play
 * and before it on a fast one.
 */
export async function settleWorkers(maxMs = 50, whole = false) {
  if (!live.size) return 0
  const start = performance.now()
  const late = createDeferred<boolean>()
  const timer = setTimeout(() => late.resolve(false), maxMs)
  let rested = false
  while (!rested) {
    const seen = exchanged
    const answered = await Promise.race([askAll(), late.promise])
    // An answer taken past the bound came late, whichever this thread's loop took first.
    if (!answered || performance.now() - start > maxMs) break
    rested = exchanged === seen
  }
  clearTimeout(timer)
  if (whole && !rested)
    throw new Error(
      `BENCH_WORKERS: ${live.size} workers still busy ${(maxMs / 1000).toFixed(1)} s ` +
        'after the frame that asked them',
    )
  return performance.now() - start
}

/** Installs the `Worker` once on this thread's global. */
export function installWorker() {
  if (globalThis.Worker !== (NodeWorker as unknown)) globalThis.Worker = NodeWorker as never
}
