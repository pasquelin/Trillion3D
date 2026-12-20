// A failed page task is raised where it was asked as the failure contract says
// (`PageTaskFailed.refusal`, `workCode.ts`): a named refusal by its code — a cut the browser refuses
// the SDK module's memory for is `MEMORY_REFUSED` —, never its bare words.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import {
  cutHelpers,
  cutPagesOffThread,
  fieldTasks,
  patientTask,
  SHARE_TRIANGLES,
  type FieldTaskRun,
} from './workCode.ts'
import { packDrawn, shareableTriangles, sharedTriangles } from '../runtime/runtimePack.ts'
import { HeldWorker, postedNames, withHeldWorkers } from '../../session/host/workerPool.fixture.ts'
import { ownMemoryPages } from '../../wasm/wasmMemory.ts'
import type { PageWorkerGreeting } from './pool.ts'

const MODULE = readFileSync(join(import.meta.dirname, '../../wasm/kernels.wasm'))

test('a cut refused by name is raised by that name on the thread that asked', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(MODULE))
  t.mock.method(WebAssembly, 'instantiate', () => {
    throw new RangeError(
      'WebAssembly.instantiate(): Out of memory: Cannot allocate Wasm memory for new instance',
    )
  })
  const drawn = {
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    uvs: null,
    colors: null,
    indices: new Uint32Array([0, 1, 2]),
  }
  await assert.rejects(
    cutPagesOffThread('cut', packDrawn(drawn, false, false)),
    (error: EngineError) => error.code === 'MEMORY_REFUSED' && /reload/.test(error.message),
  )
})

// A run-time field measured whole on the CPU while the device's program compiles is asked of the workers with a signal: run on the
// thread that asked, it would hold the page's frames for seconds (#1599). Mutant: the `if (lane.signal)` branch of `patientTask` removed,
// red: the task runs on this thread and answers.
test('a task its caller may withdraw is never run on the thread that asked: with no worker, it rejects', async () => {
  const cells = new TextEncoder().encode(JSON.stringify({ version: 4, nodes: [] }))
  const signal = new AbortController().signal
  await assert.rejects(patientTask('cells', cells, {}, undefined, { signal }), /PAGE_TASK_WORKER/)
  assert.equal((await patientTask('cells', cells)).ok, true, 'without one, it runs here')
})

// A build's record tells the worker's own time on a half from the wait for a worker (#1599). Mutants, each red: `run.taskMs =
// answer.taskMs` removed from the plan, then from the assembly.
test('both halves of a run-time field tell the time the task itself took', async () => {
  const [a, b, c, d] = [
    [0, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ]
  const positions = new Float32Array([a, c, b, a, b, d, a, d, c, b, c, d].flat())
  const planned: FieldTaskRun = {}
  const prepared = await fieldTasks.plan(positions, false, undefined, planned)
  assert.ok(prepared && planned.taskMs! >= 0)
  const results = new Uint32Array(prepared.points.length / 2).fill(0xffffffff)
  const finished: FieldTaskRun = {}
  assert.ok(await fieldTasks.finish(-1, positions, false, { results }, undefined, finished))
  assert.ok(finished.taskMs! >= 0)
})

// Each page worker read and compiled the SDK module on its own at its first cut, 100 to 300 ms each, the pool's workers started one
// by one as tasks came (#1677). Mutants, each red: the greeting left out of `createPageWorkPool` (no worker is handed the module);
// `await share()` removed from `patientTask` (the cut's worker starts before the module is known, greeted after its cut); `warm()`
// removed from `share` (one worker for one cut).
test('a cut waits for the module compiled once here, and every worker of the pool starts greeted with it, before its task', (t) =>
  withHeldWorkers(async () => {
    t.mock.method(globalThis, 'fetch', async () => new Response(MODULE))
    // A module of its own, its compile not shared with this file's other imports: a specifier the
    // type check does not resolve, the query being no file's.
    const warmed = './workCode.ts?warmed'
    const code = (await import(warmed)) as typeof import('./workCode.ts')
    code.admit(8)
    const drawn = {
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      uvs: null,
      colors: null,
      indices: new Uint32Array([0, 1, 2]),
    }
    void code.cutPagesOffThread('cut', packDrawn(drawn, false, false))
    for (let i = 0; i < 100 && !HeldWorker.made.length; i++)
      await new Promise((resolve) => setTimeout(resolve, 5))
    const workers = code.poolWorkers()!
    assert.ok(workers >= 1)
    assert.equal(HeldWorker.made.length, workers, 'every worker the pool may hold started')
    for (const worker of HeldWorker.made) {
      const first = worker.posted[0] as unknown as PageWorkerGreeting
      assert.ok(first.sdkWasm.module instanceof WebAssembly.Module, 'greeted with the module first')
      assert.equal(first.sdkWasm.pages, ownMemoryPages(MODULE))
    }
    assert.deepEqual(
      HeldWorker.made.map((worker) => worker.posted.length),
      [2, ...Array<number>(workers - 1).fill(1)],
      'the cut, after the greeting, on one worker',
    )
    code.closePool()
  }))

/** A static surface of `SHARE_TRIANGLES` × 2, packed with its `levels` or in one level, cut on a
 *  pool of 8: the cut asked first with a port to each helper, then each helper. */
const helpedCut = (t: TestContext, levels: boolean) =>
  withHeldWorkers(async () => {
    t.mock.method(globalThis, 'fetch', async () => new Response(MODULE))
    const code = (await import(`./workCode.ts?shared-${levels}`)) as typeof import('./workCode.ts')
    code.admit(8)
    const triangles = code.SHARE_TRIANGLES * 2
    const drawn = {
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      uvs: null,
      colors: null,
      indices: new Uint32Array(triangles * 3).map((_, i) => i % 3),
    }
    void code.cutPagesOffThread('cut', packDrawn(drawn, false, levels))
    for (let i = 0; i < 100 && postedNames().flat().length < 2; i++)
      await new Promise((resolve) => setTimeout(resolve, 5))
    const workers = code.poolWorkers()!
    const helpers = code.cutHelpers(triangles, workers)
    assert.equal(helpers, Math.min(2, workers - 1))
    const asked = HeldWorker.made
      .flatMap((worker) => worker.posted)
      .filter((one) => one.op === 'cut' || one.op === 'cutHelp') as unknown as {
      id: number
      op: string
      share?: MessagePort[]
    }[]
    asked.sort((a, b) => a.id - b.id)
    assert.deepEqual(
      asked.map((one) => [one.op, one.share?.length]),
      [['cut', helpers || undefined], ...Array(helpers).fill(['cutHelp', 1])],
      'the cut first, with a port to each helper',
    )
    for (const one of asked) for (const port of one.share ?? []) port.close()
    code.closePool()
  })

// A mesh's cut ran on one worker, its levels' reductions in turn, the other workers idle: 6.2 s for
// one tree (#1677). Mutants, each red: `start` never called (no helper is asked); the helpers
// submitted before the cut (a helper takes the first worker).
test('a static surface past the share size is cut first, then helped by one worker per share', (t) =>
  helpedCut(t, true))

// A large surface its waves carry is cut in one level (`cutContent.ts`, `refinable`): its level 0
// partition ran 1.3 to 2 s on one worker, the others idle (#1677). Its spatial parts are shared.
test('a static surface cut in one level past the share size is helped as one with levels', (t) =>
  helpedCut(t, false))

test('a cut takes one helper per share size, every worker but its own at most, none for a cut no worker shares', () => {
  const share = SHARE_TRIANGLES
  assert.equal(cutHelpers(0, 8), 0)
  assert.equal(cutHelpers(share - 1, 8), 0)
  assert.equal(cutHelpers(share * 3, 8), 3)
  assert.equal(cutHelpers(share * 30, 8), 7)
  assert.equal(cutHelpers(share * 30, 1), 0)
  const flat = {
    positions: new Float32Array(9),
    normals: new Float32Array(0),
    uvs: null,
    colors: null,
  }
  const drawn = { ...flat, indices: new Uint32Array(share * 3) }
  assert.equal(sharedTriangles(packDrawn(drawn, false, true)), share)
  assert.equal(sharedTriangles(packDrawn(drawn, true, true)), 0, 'blended')
  assert.equal(sharedTriangles(packDrawn(drawn, false, false)), 0, 'no levels')
  // A cut in one level is shared too: its spatial parts (#1677).
  assert.equal(shareableTriangles(packDrawn(drawn, false, false)), share, 'shareable, no levels')
  assert.equal(shareableTriangles(packDrawn(drawn, true, false)), 0, 'blended')
})
