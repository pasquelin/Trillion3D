// The first module of every bench worker thread: gives it the worker globals a browser worker has
// (`self`, `postMessage`, `onmessage`, `location`, `fetch` of its own files, `Worker`), then imports
// the engine's worker module. Messages that arrive before that module listens wait for it, as a
// browser worker's do. The bench's rest ask (`NodeWorker.rest`) is never handed to the module: it
// goes back once the messages before it were handled — their handler returned, and the promise it
// returned settled —, so the thread itself says it is at rest, whatever time it spent.
import { parentPort, workerData } from 'node:worker_threads'
import { settledAll } from '../../packages/sdk-core/src/runtime/deferred.ts'
import { countReadsOn, installFileFetch } from './fileFetch.ts'
import { installWorker, isRestAsk } from './worker.ts'

const port = parentPort!
const { url, search, reads } = workerData as {
  url: string
  search: string
  reads: SharedArrayBuffer
}
const scope = globalThis as unknown as Record<string, unknown> & EventTarget
const events = new EventTarget()

// Its reads count on the counter of the thread that started it, so a frame there waits for them.
countReadsOn(reads)
installFileFetch()
installWorker()
const location = new URL(url)
location.search = search
Object.assign(scope, {
  self: scope,
  location,
  postMessage: (data: unknown, transfer?: Transferable[]) =>
    port.postMessage(data, transfer as never),
  addEventListener: events.addEventListener.bind(events),
  removeEventListener: events.removeEventListener.bind(events),
  close: () => process.exit(0),
})

class WorkerMessage extends Event {
  readonly data: unknown
  constructor(data: unknown) {
    super('message')
    this.data = data
  }
}

/** The promises the module's handler returned, unsettled yet: the work a message left once its
 *  handler returned — a task awaiting its imports, its reads. */
const owed = new Set<Promise<unknown>>()

const deliver = (data: unknown) => {
  const event = new WorkerMessage(data)
  const left = (scope.onmessage as ((e: Event) => unknown) | undefined)?.(event)
  events.dispatchEvent(event)
  if (!(left instanceof Promise)) return
  owed.add(left)
  // `finally` passes a failure on, unhandled, as a browser worker leaves it.
  void left.finally(() => owed.delete(left))
}

/** Sends the bench's rest ask back once the work the messages before it left is done. */
function answer(ask: unknown) {
  void Promise.resolve(settledAll(owed)).then(() => port.postMessage(ask))
}

const receive = (data: unknown) => (isRestAsk(data) ? answer(data) : deliver(data))

const early: unknown[] = []
let ready = false
port.on('message', (data) => (ready ? receive(data) : early.push(data)))
await import(url)
ready = true
for (const data of early.splice(0)) receive(data)
