// Batch H2: the bounded pool of module workers, proved with real `worker_threads` threads
// behind `NodeWorker`. Hostile inputs: a runner dead on construction, a runner that dies
// after its first answer, a pool retired with work queued.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPageWorkPool } from './pool.ts'
import { NodeWorker } from '../../../../../bench/kit/worker.ts'
import {
  DeadNodeWorker,
  FlakyNodeWorker,
  withNodeWorkerShim,
} from '../../../../../bench/oracles/browser/pageWorkNodeWorker.ts'
import { postedNames, withHeldWorkers } from '../../session/host/workerPool.fixture.ts'

/** A task every worker answers at once: two bytes hold no cell file, a refusal comes back. */
const short = () => new ArrayBuffer(2)
const codeOf = (answer: unknown) => (answer as { code?: string }).code

test('a runner dead on construction answers PAGE_TASK_WORKER without ever blocking', () =>
  withNodeWorkerShim(DeadNodeWorker as unknown as typeof NodeWorker, async () => {
    const pool = createPageWorkPool(2)
    assert.equal(codeOf(await pool.submit('cells', short())), 'PAGE_TASK_WORKER')
    assert.equal(pool.alive, false)
  }))

test('a runner that dies after its first answer answers PAGE_TASK_WORKER to the next job', () =>
  withNodeWorkerShim(FlakyNodeWorker as unknown as typeof NodeWorker, async () => {
    const pool = createPageWorkPool(1)
    assert.equal((await pool.submit('cells', short())).ok, true, 'the first answer must succeed')
    assert.equal(pool.alive, true)
    assert.equal(codeOf(await pool.submit('cells', short())), 'PAGE_TASK_WORKER')
    assert.equal(pool.alive, false, 'the pool must be broken after the worker dies')
    // A dead pool answers at once, without ever trying a new runner.
    assert.equal(codeOf(await pool.submit('cells', short())), 'PAGE_TASK_WORKER')
  }))

// A cut is long work by its op, so a field's plan never waits behind the cuts a cold store makes again (#1599). Mutant: `LONG` an
// empty set, red: the cut counts as short, and the plan waits for the worker it holds.
test('a cut holds a worker as long work: a field’s plan asked behind it is posted at once, to a worker of its own', () =>
  withHeldWorkers(async () => {
    const pool = createPageWorkPool(1)
    void pool.submit('cut', short())
    void pool.submit('fieldPlan', short())
    assert.deepEqual(postedNames(), [['cut'], ['fieldPlan']])
  }))

test('a retired pool finishes the work it was given, the queued too, then closes', () =>
  withNodeWorkerShim(NodeWorker, async () => {
    const pool = createPageWorkPool(1)
    // One worker: the second task waits in the queue when the pool retires — a session closing
    // while the cells it asked are still being read.
    const first = pool.submit('cells', short())
    const queued = pool.submit('cells', short())
    pool.retire()
    assert.equal(codeOf(await first), 'PAGE_TASK_FAILED', 'the worker read the first task')
    assert.equal(codeOf(await queued), 'PAGE_TASK_FAILED', 'the retirement dropped queued work')
    assert.equal(pool.alive, false, 'the pool closes once its work is done')
    // A retired pool takes no new work: its caller does it on the main thread.
    assert.equal(codeOf(await pool.submit('cells', short())), 'PAGE_TASK_WORKER')
  }))
