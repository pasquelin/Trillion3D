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

// The bytes a request hands the worker go back with its answer, moved, never copied
// (`handedOver`, the list the worker's answer transfers): kept by the worker that ran the task,
// they stayed till its own collection, which a worker waiting between tasks seldom runs — each
// cut's bytes held meanwhile, past the main thread's collections —, and a field-finish request's
// voxels and doubtful ones with them. Read on the list itself: what a thread holds of a buffer
// moved across waits on the collections of both, whose turns no test sets. Mutant: the answer
// handing over its own buffers alone, red.
test("a refusal hands back the request's bytes, a field's voxels and doubtful ones beside", () => {
  const source = new ArrayBuffer(2)
  assert.deepEqual(handedOver({ protocol: PAGE_TASK_PROTOCOL, id: 1, op: 'cells', source }, []), [
    source,
  ])
  const [voxels, at, settled] = [8, 4, 8].map((bytes) => new ArrayBuffer(bytes))
  const field = { doubleSided: false, mesh: 0, voxels, doubtfulAt: at, doubtfulSettled: settled }
  const request: PageTaskRequest = {
    ...{ protocol: PAGE_TASK_PROTOCOL, id: 2, op: 'fieldFinish', source, field },
  }
  assert.deepEqual(handedOver(request, []), [source, voxels, at, settled])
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
