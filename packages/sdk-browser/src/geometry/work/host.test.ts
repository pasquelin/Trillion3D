// Lot H2: the page-task host — a page's digest taken where it lands, the pool cap, and `null`
// metrics until something is measured. Hostile inputs: a dead worker, a worker that vanishes after
// its first answer.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { pageWorkerCount } from '../../../../sdk-core/src/page/taskContracts.ts'
import {
  configurePageWorkers,
  cutRank,
  viewPerScan,
  pageWorkStats,
  patientTask,
  releasePageWorkers,
  verifyPageBytes,
  warmPageWorkers,
  work,
} from './host.ts'
import { readFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { LOAD_PRIORITY, loadRank } from '../streaming/viewBand.ts'
import { HeldWorker, withHeldWorkers } from '../../session/host/workerPool.fixture.ts'
import { NodeWorker } from '../../../../../bench/kit/worker.ts'
import {
  DeadNodeWorker,
  FlakyNodeWorker,
  withNodeWorkerShim,
} from '../../../../../bench/oracles/browser/pageWorkNodeWorker.ts'

/** A cell file of no node: the smallest task a worker reads whole. */
const emptyCells = () => new TextEncoder().encode(JSON.stringify({ version: 4, nodes: [] }))

function withCores<T>(n: number, run: () => Promise<T>) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', {
    value: { hardwareConcurrency: n },
    configurable: true,
  })
  return run().finally(() => {
    if (previous) Object.defineProperty(globalThis, 'navigator', previous)
  })
}

// First of the file: a task before it reads the module in vain here, Node fetching no file URL, which the loader keeps.
// A world's first cut found every page worker cold: its code, then the SDK module read and compiled, 100 to 300 ms each (#1677).
// Mutant, red: `warm` left out of `workCode.ts`'s `share` (no worker before a task).
test('a world asking to open starts the page workers, each greeted with the compiled module, before any task', (t) =>
  withHeldWorkers(async () => {
    const module = readFileSync(join(import.meta.dirname, '../../wasm/kernels.wasm'))
    t.mock.method(globalThis, 'fetch', async () => new Response(module))
    releasePageWorkers()
    configurePageWorkers(2)
    warmPageWorkers()
    const greeted = () =>
      HeldWorker.made.length && HeldWorker.made.every((one) => one.posted.length)
    for (let i = 0; i < 100 && !greeted(); i++)
      await new Promise((resolve) => setTimeout(resolve, 5))
    assert.equal(HeldWorker.made.length, pageWorkerCount(availableParallelism(), 2))
    for (const worker of HeldWorker.made)
      assert.deepEqual(
        worker.posted.map((one) => Object.keys(one)),
        [['sdkWasm']],
      )
    releasePageWorkers()
  }))

test('with no check, the counts are null, not zero, and no pool is open', () => {
  releasePageWorkers()
  assert.deepEqual(pageWorkStats(), { checked: null, checkMs: null, workers: null })
})

test('a page is checked where it landed: its digest, its bytes untouched, counted', async () => {
  releasePageWorkers()
  const bytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])
  const view = new Uint8Array([9, ...bytes, 9]).subarray(1, 9)
  const expected = createHash('sha256').update(bytes).digest('hex')
  assert.equal(await verifyPageBytes(bytes.slice().buffer), expected)
  assert.equal(await verifyPageBytes(view), expected, 'a view is hashed over its own bytes')
  assert.deepEqual([...view], [...bytes], 'the bytes stay where they were')
  const { checked, checkMs, workers } = pageWorkStats()
  assert.equal(checked, 2)
  assert.ok(checkMs! >= 0)
  assert.equal(workers, null, 'a check opens no worker')
  releasePageWorkers()
})

test('pool size is bounded by cores, the cap and admission, and is readable in the metrics', () =>
  withNodeWorkerShim(NodeWorker, () =>
    withCores(8, async () => {
      releasePageWorkers()
      configurePageWorkers(2)
      const answer = await patientTask('cells', emptyCells())
      assert.equal(answer.ok, true)
      assert.equal(pageWorkStats().workers, pageWorkerCount(8, 2))
      releasePageWorkers()
    }),
  ))

test('a worker dead at start never loses a task: the main thread reads it', () =>
  withNodeWorkerShim(DeadNodeWorker as unknown as typeof NodeWorker, async () => {
    releasePageWorkers()
    configurePageWorkers(1)
    assert.equal((await patientTask('cells', emptyCells())).ok, true)
    assert.equal(pageWorkStats().workers, 0, 'the broken pool is told as no worker')
    assert.equal((await patientTask('cells', emptyCells())).ok, true)
    releasePageWorkers()
  }))

test('a task whose worker vanished is read on the main thread from the bytes it kept', () =>
  withNodeWorkerShim(FlakyNodeWorker as unknown as typeof NodeWorker, async () => {
    releasePageWorkers()
    configurePageWorkers(1)
    await patientTask('cells', emptyCells()) // the one answer the flaky worker gives
    const source = emptyCells()
    const answer = await patientTask('cells', source)
    assert.equal(answer.ok, true)
    assert.ok(answer.ok && answer.cells?.nodes === 0)
    assert.equal(source.byteLength, emptyCells().byteLength, 'the worker took a copy')
    releasePageWorkers()
  }))

test("a task its world's release overtook opens no pool: the main thread reads it", () =>
  withNodeWorkerShim(DeadNodeWorker as unknown as typeof NodeWorker, async () => {
    await work()
    releasePageWorkers()
    const task = patientTask('cells', emptyCells())
    releasePageWorkers()
    assert.equal((await task).ok, true, 'read on the main thread')
    assert.equal(pageWorkStats().workers, null, 'no pool opened, which nothing would retire')
    assert.equal((await patientTask('cells', emptyCells())).ok, true)
    assert.equal(pageWorkStats().workers, 0, 'a task asked after opens one (here, broken)')
    releasePageWorkers()
  }))

// A cut carried no place in the view: the pool took them first asked, first served (#1677). One view
// for the page then: the last world made set it, and its close took it from the others, whose cuts
// ranked by another camera, then all as the first band (#1677). Mutants, each red: `viewStep` read
// with no view (`view?.()` as a fixed view); the order's view not read (`view` from a global).
test("a cut ranks by its view band as its own world's view stands when read, the first band with no box or no view", () => {
  const ahead = [-1, -1, -11, 1, 1, -9],
    behind = [-1, -1, 9, 1, 1, 11]
  const pose = { eye: [0, 0, 0], axis: [0, 0, -1] },
    other = { eye: [0, 0, 0], axis: [0, 0, 1] }
  const view = () => pose
  const later = cutRank({ box: behind, view })
  assert.equal(cutRank({ box: ahead, view })(0), loadRank(0))
  assert.equal(later(0), loadRank(2))
  assert.equal(
    cutRank({ box: behind, view: () => other })(0),
    loadRank(0),
    'another world, its own',
  )
  assert.equal(later(0), loadRank(2), 'kept by its world, whatever the other')
  assert.equal(cutRank({ view })(0), loadRank(0), 'no box: the first band, prudent')
  assert.equal(cutRank({ box: behind, priority: LOAD_PRIORITY.critical, view })(0), loadRank(2, 0))
  pose.axis = [0, 0, 1]
  assert.equal(later(0), loadRank(0), 'read again as the view turned')
  assert.equal(cutRank({ box: ahead })(0), loadRank(0), 'no view: the first band')
})

// The own cut of a large mesh its stand-in draws took every worker for seconds, the stand-ins of the
// meshes behind it in the queue waiting: what shows nothing yet is cut first (#1606).
test('the cut of a mesh its stand-in draws ranks after every cut of what nothing shows', () => {
  const box = [-1, -1, -11, 1, 1, -9]
  const drawn = { box, priority: LOAD_PRIORITY.critical, shown: true }
  assert.ok(
    cutRank(drawn)(0) > loadRank(4, LOAD_PRIORITY.deferred),
    'behind all, deferred ones too',
  )
  assert.equal(cutRank(drawn, true)(0), loadRank(0, LOAD_PRIORITY.critical), 'its stand-in in turn')
})

// Each worker freed ranked every cut queued, each rank reading the camera anew: N² reads of the view
// with a meadow's 1800 cuts queued (#1677). Mutant, red: the view read at each rank (`viewPerScan`
// reading whatever the scan).
test("a world's view is read once per post of the queue, whatever the number of cuts ranked", () => {
  let reads = 0
  const view = viewPerScan(() => (reads++, { eye: [0, 0, 0], axis: [0, 0, -1] }))
  const ranks = [-11, 9, -11].map((z) => cutRank({ box: [-1, -1, z, 1, 1, z + 2], view }))
  assert.deepEqual(
    ranks.map((rank) => rank(1)),
    [loadRank(0), loadRank(2), loadRank(0)],
  )
  assert.equal(reads, 1, 'once for the post')
  ranks[1](2)
  assert.equal(reads, 2, 'again at the next')
})
