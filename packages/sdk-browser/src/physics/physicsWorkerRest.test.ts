// The physics worker returns, from its `onmessage`, the work a message leaves that the page's next
// frames wait on, settled once done or failed: its start until it posted `ready`. A bench worker
// answers its rest ask once that settled (`bench/kit/workerBoot.ts`): a frame never begins while
// the physics still loads its module, whatever this machine's speed and load. The start reads its
// module from a file, which an answer that waits on nothing never waits behind. A pool thread
// returns nothing: it tells its load, or its failure, to the stepping worker, whose start waits.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { NodeWorker, settleWorkers, type PortEvent } from '../../../../bench/kit/worker.ts'
import { JOLT_THREAD_LOADED, type JoltThreadStart } from './joltThreads.ts'
import type { FromPhysics } from './protocol.ts'
import { physicsStart } from './worker.fixture.ts'

/** The longest the workers may owe their rest here, ms: past it, the wait ends by name. */
const REST_MS = 60_000

/** The types of the messages the physics worker posted by the time it answered a rest ask sent
 *  right after its start, its module read from `wasm`, a file beside this one. */
async function heardBeforeRest(t: TestContext, wasm: string) {
  const worker = new NodeWorker(new URL('./physicsWorker.ts', import.meta.url))
  t.after(() => worker.terminate())
  const heard: string[] = []
  worker.addEventListener('message', (event) =>
    heard.push(((event as PortEvent).data as FromPhysics).type),
  )
  const start = physicsStart(new URL(wasm, import.meta.url).href)
  worker.postMessage(start, start.buffers)
  await settleWorkers(REST_MS, true)
  return heard
}

test('a rest asked right after the physics start waits for its ready (#1598)', async (t) => {
  const heard = await heardBeforeRest(t, './joltPhysics.wasm')
  assert.equal(heard[0], 'ready', `heard before the rest: ${heard.join(', ') || 'nothing'}`)
})

test('a physics start that fails is told as before, then its rest answered (#1598)', async (t) => {
  // No such file: the start reads it in vain and fails, named by its address.
  assert.deepEqual(await heardBeforeRest(t, './absent.wasm'), ['error'])
})

/** A module of nothing: a thread's instance is up at once, and lacks what the thread then runs. */
const EMPTY = new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0])
/** A module that imports a function no one gives (`nope.f`): no instance of it can be made. */
const UNLINKED = new Uint8Array([
  // The header, a type of no parameter nor result, then the import of `nope.f` of that type.
  ...[0, 0x61, 0x73, 0x6d, 1, 0, 0, 0],
  ...[1, 4, 1, 0x60, 0, 0],
  ...[2, 10, 1, 4, 0x6e, 0x6f, 0x70, 0x65, 1, 0x66, 0, 0],
])

/** The words a pool thread of `bytes`, run by the physics worker, tells until its failure, which
 *  the stepping worker's pool waits on (`joltWorkerPool`); rejects with a failure left untold. */
function toldByThread(t: TestContext, bytes: Uint8Array<ArrayBuffer>) {
  const worker = new NodeWorker(new URL('./physicsWorker.ts', import.meta.url))
  t.after(() => worker.terminate())
  const heard: string[] = []
  const told = new Promise<string[]>((done, untold) => {
    worker.addEventListener('message', (event) => {
      heard.push(((event as PortEvent).data as { type: string }).type)
      if (heard.at(-1) === 'error') done(heard)
    })
    worker.addEventListener('error', (event) => untold((event as PortEvent).error))
  })
  const module = new WebAssembly.Module(bytes)
  const memory = new WebAssembly.Memory({ initial: 1, maximum: 1, shared: true })
  const at = { thread: 0, top: 0, low: 0, entry: 0, arg: 0 }
  const start: JoltThreadStart = { type: 'thread', module, memory, ...at }
  worker.postMessage(start)
  return told
}

test('a pool thread tells its load, then its failure (#1598)', async (t) => {
  assert.deepEqual(await toldByThread(t, EMPTY), [JOLT_THREAD_LOADED.type, 'error'])
  assert.deepEqual(await toldByThread(t, UNLINKED), ['error'])
})
