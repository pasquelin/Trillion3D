// Lot H2: the real entry point of the page worker, run by a real `worker_threads` thread
// (the bridge of `../../../../../bench/oracles/browser/pageWorkNodeWorker.ts`), without touching the file itself.
// Hostile inputs: a message of another contract version, a source too short to read.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PAGE_TASK_PROTOCOL,
  type PageTaskAnswer,
  type PageTaskRequest,
} from '../../../../sdk-core/src/page/taskContracts.ts'
import { handedOver } from './task.ts'
import { NodeWorker } from '../../../../../bench/kit/worker.ts'
import { gcOf } from '../../../../math/src/collector.fixture.ts'

const SOURCE = new URL('./pageWorker.ts', import.meta.url)

/** The next message received from the worker, or a timeout elapsed with nothing received. The timeout is wide: on a loaded machine, worker startup exceeds a second, and assertions rest on the identifier received, never on time. */
function next(worker: NodeWorker, timeoutMs = 10_000): Promise<PageTaskAnswer | null> {
  return new Promise((resolve) => {
    const minuteur = setTimeout(() => resolve(null), timeoutMs)
    worker.onmessage = (event: { data: unknown }) => {
      clearTimeout(minuteur)
      resolve(event.data as PageTaskAnswer)
    }
  })
}

test('a message of another protocol is ignored, the next valid request answers alone', async () => {
  const worker = new NodeWorker(SOURCE)
  try {
    // Two bytes hold no cell file: the valid request answers a refusal, under its own id.
    const request = { op: 'cells', source: new ArrayBuffer(2), name: 'short.cells' }
    worker.postMessage({ protocol: 999, id: 1, ...request }, [])
    worker.postMessage({ protocol: PAGE_TASK_PROTOCOL, id: 2, ...request }, [])
    const reponse = await next(worker)
    assert.ok(reponse, 'no answer received')
    assert.equal(reponse!.id, 2, 'the off-protocol message answered wrongly')
    assert.equal(reponse!.ok, false)
    assert.equal((reponse as { code: string }).code, 'PAGE_TASK_FAILED')
  } finally {
    await worker.terminate()
  }
})

// The bytes a request hands the worker go back with its answer, moved, never copied: kept by the
// worker that ran the task, they stayed till its own collection, which a worker waiting between
// tasks seldom runs — each cut's bytes held meanwhile, past the main thread's collections. A
// request of 8 MB the worker refuses (no cell file reads from zeros), answered: once the main
// thread collected, the bytes are free. Mutant: the answer handing over its own buffers alone, red.
test("a request's bytes leave the worker with its answer, freed by the collector that asked", async () => {
  const gc = gcOf()
  const worker = new NodeWorker(SOURCE)
  try {
    const held = () => {
      gc()
      return process.memoryUsage().arrayBuffers
    }
    // The worker started and answered once before the reading.
    worker.postMessage(
      { protocol: PAGE_TASK_PROTOCOL, id: 1, op: 'cells', source: new ArrayBuffer(2) },
      [],
    )
    assert.ok(await next(worker), 'the worker answers')
    const before = held()
    const source = new ArrayBuffer(8 << 20)
    worker.postMessage(
      { protocol: PAGE_TASK_PROTOCOL, id: 2, op: 'cells', source, name: 'zeros.cells' },
      [source],
    )
    assert.equal((await next(worker))?.id, 2)
    await new Promise((done) => setImmediate(done))
    const grown = held() - before
    assert.ok(grown < 1 << 20, `${grown} bytes held once the answer came`)
  } finally {
    await worker.terminate()
  }
})

// A field-finish request carries, beside its triangles, the voxels the device measured and the
// ones it doubted (`finishFieldOffThread`): the worker kept them once the task ended, as it kept
// `source` before. The pool copies them to the worker; here they are transferred, so that what the
// worker holds is this thread's to count. Two bytes hold no triangle: the task refuses at once, and
// its answer hands them back all the same. Mutant: the request's `source` alone handed back, red.
test("a field-finish request's voxels and doubtful ones leave the worker with its answer", async () => {
  const gc = gcOf()
  const worker = new NodeWorker(SOURCE)
  try {
    const held = () => {
      gc()
      return process.memoryUsage().arrayBuffers
    }
    const ask = (id: number, bytes: number) => {
      const field = {
        doubleSided: false,
        mesh: 0,
        voxels: new ArrayBuffer(2 * bytes),
        doubtfulAt: new ArrayBuffer(bytes),
        doubtfulSettled: new ArrayBuffer(bytes),
      }
      const request = {
        protocol: PAGE_TASK_PROTOCOL,
        id,
        op: 'fieldFinish',
        source: new ArrayBuffer(2),
        field,
      }
      worker.postMessage(request, [field.voxels, field.doubtfulAt, field.doubtfulSettled])
      return next(worker)
    }
    // The worker started, and loaded the task's modules, before the reading.
    assert.equal((await ask(1, 8))?.ok, false, 'the worker refuses two bytes of triangles')
    const before = held()
    assert.equal((await ask(2, 2 << 20))?.id, 2)
    await new Promise((done) => setImmediate(done))
    const grown = held() - before
    assert.ok(grown < 1 << 20, `${grown} bytes held once the answer came`)
  } finally {
    await worker.terminate()
  }
})

// A transfer refuses a buffer named twice (`DataCloneError`): one the answer transfers already,
// or two of the request's fields name, goes once. Mutant: the request's buffers handed over beside
// the answer's without looking at those already there, red.
test('a buffer the answer transfers, or two fields of the request name, is handed over once', () => {
  const [source, shared, settled, made] = [4, 4, 8, 4].map((bytes) => new ArrayBuffer(bytes))
  const field = { doubleSided: true, voxels: shared, doubtfulAt: shared, doubtfulSettled: settled }
  const request: PageTaskRequest = {
    protocol: PAGE_TASK_PROTOCOL,
    id: 1,
    op: 'fieldFinish',
    source,
    field,
  }
  assert.deepEqual(handedOver(request, [made, source]), [made, source, shared, settled])
})
