// The hardware benchmark is a module, on by default: a world that says nothing of it measures as it
// always did — under 'auto' with nothing kept for its adapter, one run before its decision, its code
// asked once and its worker started once —; off, the machine is never measured: no code asked, no
// worker started, 'auto' reading the result kept for the adapter, else every group at max, and a
// run asked refused (MODULE_OFF) before anything is fetched. Its stop refuses a run under way at
// once, wherever it stands, its worker terminated and nothing kept; its start starts none, and a
// run asked again measures anew. Two worlds share a measure, each under its own stop: the measure
// goes on while one of them still waits on it.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { BENCHMARK_MODULE } from '../../../../sdk-core/src/modules/benchmark/descriptor.ts'
import { adapterKey } from '../../../../sdk-core/src/modules/benchmark/benchmarkResult.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { QUALITY_GROUPS } from '../../../../sdk-core/src/runtime/renderSettings.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { quality } from '../../session/world/quality.fixture.ts'
import { fakeWorker, KEPT } from './benchmark.fixture.ts'
import { benchmarkLife, createPageStore, worldBenchmark } from './benchmarkSource.ts'
import { runHardwareBenchmark } from './hardwareBenchmark.ts'

const INFO = { vendor: 'v', architecture: 'a', device: 'module', description: 'x' }
const ADAPTER = adapterKey(INFO)

/** The refusal of a run while the module is off, the page's word holding it so. */
const OFF = {
  code: 'MODULE_OFF',
  message:
    "world.quality.benchmark() asks the benchmark module: turn it on first (world.modules.set('benchmark', true)).",
}

/** Every microtask the run's steps queue, run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

/** What a world's benchmark asked: its code fetched, its workers started. */
type Asked = { loads: number; workers: number }

/** The benchmark family as a page fetches it, counted, its arrival held by `arrival`: the run
 *  itself, its worker `worker`, on the world's device. */
const familyOf =
  (asked: Asked, worker: ReturnType<typeof fakeWorker>, arrival?: Promise<void>) => async () => {
    asked.loads++
    await arrival
    return ((options, signal, _needs, shared) => {
      const needs = {
        worker: () => (asked.workers++, worker as unknown as Worker),
        device: () => assert.fail('the world’s own device'),
      }
      return runHardwareBenchmark(options, signal, needs, shared)
    }) as typeof runHardwareBenchmark
  }

/** How a world of a test is made: its preset, the page's store, the device it draws on (one of
 *  its own on the same adapter by default), its grant and the end of its work, the family's code
 *  (the counted run by default) and its arrival, whether its worker holds its first test. */
type Made = {
  store?: ReturnType<typeof createPageStore>
  device?: object
  granted?: Promise<void>
  flushed?: Promise<void>
  load?: () => Promise<typeof runHardwareBenchmark>
  arrival?: Promise<void>
  holds?: boolean
}

/** A world's benchmark under its modules, its quality under `preset`: what the world's parts make
 *  of it on a device that states its adapter and times nothing on the GPU. */
function worldOf(t: TestContext, preset: 'auto' | 'max', made: Made = {}) {
  const { store = createPageStore(), granted = Promise.resolve(), holds = false } = made
  const asked: Asked = { loads: 0, workers: 0 }
  const worker = fakeWorker(0.05, holds)
  const disposal = new AbortController()
  const life = benchmarkLife(
    () => modules.page.state('benchmark'),
    () => disposal.signal.aborted,
  )
  const modules = createWorldModules({ canvas: {} as never, changed: () => {}, benchmark: life })
  t.after(() => modules.dispose())
  const drawing = made.device ?? {
    features: new Set(),
    adapterInfo: INFO,
    queue: { onSubmittedWorkDone: () => made.flushed ?? Promise.resolve() },
  }
  const load = made.load ?? familyOf(asked, worker, made.arrival)
  const source = worldBenchmark(
    { pending: granted, gpuDevice: drawing as unknown as GPUDevice },
    life,
    store,
    load,
  )(disposal.signal)
  const dispose = () => disposal.abort(new Error('WORLD_DISPOSED'))
  const parts = { modules, asked, worker, source, dispose, device: drawing }
  return { ...quality({ preset }, undefined, source), ...parts }
}

test('the benchmark module is on by default and has no parts', () => {
  assert.deepEqual(
    [BENCHMARK_MODULE.name, BENCHMARK_MODULE.enabledByDefault, BENCHMARK_MODULE.parts],
    ['benchmark', true, []],
  )
})

test('no word: auto with nothing kept measures once before its decision, as it always did', async (t) => {
  const { modules, quality: q, decided, asked, worker, source } = worldOf(t, 'auto')
  assert.deepEqual(modules.page.state('benchmark'), { enabled: true, by: 'default', parts: {} })
  await decided()
  assert.deepEqual(
    [asked.loads, asked.workers, worker.posted, worker.terminated],
    [1, 1, 20, true],
    'its code asked once, one worker running ten runs of each test, given back',
  )
  const found = q.hardware
  assert.ok(found?.cpuIndex, 'what it found is drawn')
  assert.equal((await source.saved())?.cpuIndex, found.cpuIndex, 'kept for the adapter')
})

test('a world that never asks: its start and its stop fetch nothing', async (t) => {
  const { modules, asked } = worldOf(t, 'max')
  for (const on of [false, true, false, true]) modules.page.set('benchmark', on)
  await settle()
  assert.deepEqual([asked.loads, asked.workers], [0, 0])
})

test('off: auto draws the result kept for the adapter; a run asked is refused before its code', async (t) => {
  const store = createPageStore()
  const found = async () => async () => ({ result: KEPT, adapter: ADAPTER })
  await worldOf(t, 'max', { store, load: found }).quality.benchmark() // an earlier visit's run
  const { modules, quality: q, decided, asked } = worldOf(t, 'auto', { store })
  modules.page.set('benchmark', false)
  await decided()
  assert.deepEqual(new Set(QUALITY_GROUPS.map((group) => q.get(group))), new Set(['balanced']))
  assert.equal(q.hardware?.gpuIndex, 30, 'the kept result is read')
  await assert.rejects(q.benchmark(), OFF)
  assert.deepEqual([asked.loads, asked.workers], [0, 0], 'nothing fetched, no worker')
})

test('off with nothing kept: every group at max, the machine never measured', async (t) => {
  const { modules, quality: q, decided, asked } = worldOf(t, 'auto')
  modules.page.set('benchmark', false)
  await decided()
  assert.deepEqual(new Set(QUALITY_GROUPS.map((group) => q.get(group))), new Set(['max']))
  assert.equal(q.hardware, null)
  assert.deepEqual([asked.loads, asked.workers], [0, 0])
})

/** A run asked of `world`, the module stopped where the run stands held, the hold then let go
 *  (`release`): the run refused, nothing kept; and the module started again: nothing resumes. */
async function stoppedRun(world: ReturnType<typeof worldOf>, release: () => void) {
  const run = world.quality.benchmark()
  await settle()
  world.modules.page.set('benchmark', false)
  release()
  await assert.rejects(run, OFF)
  const asked = { ...world.asked }
  world.modules.page.set('benchmark', true)
  await settle()
  assert.deepEqual(world.asked, asked, 'its start starts nothing')
  assert.equal(await world.source.saved(), null, 'nothing kept')
  assert.equal(world.quality.hardware, null)
}

test('stopped while the device is granted: no code fetched', async (t) => {
  const grant = createDeferred<void>()
  const world = worldOf(t, 'max', { granted: grant.promise })
  await stoppedRun(world, grant.resolve)
  assert.deepEqual([world.asked.loads, world.asked.workers], [0, 0])
})

test('stopped while its code arrives: no worker started', async (t) => {
  const arrival = createDeferred<void>()
  const world = worldOf(t, 'max', { arrival: arrival.promise })
  await stoppedRun(world, arrival.resolve)
  assert.deepEqual([world.asked.loads, world.asked.workers], [1, 0])
})

test('stopped during the processor tests: its worker terminated, no test run after', async (t) => {
  const world = worldOf(t, 'max', { holds: true })
  await stoppedRun(world, world.worker.answer)
  const { asked, worker } = world
  assert.deepEqual([asked.loads, asked.workers, worker.posted, worker.terminated], [1, 1, 1, true])
})

test('the world disposed stops its run as the module’s stop does: no worker started', async (t) => {
  const arrival = createDeferred<void>()
  const world = worldOf(t, 'max', { arrival: arrival.promise })
  const run = world.quality.benchmark()
  await settle()
  world.dispose()
  arrival.resolve()
  await assert.rejects(run, /WORLD_DISPOSED/)
  assert.deepEqual([world.asked.loads, world.asked.workers], [1, 0])
})

test('stopped during the last graphics round, which the device cannot recall: nothing kept', async (t) => {
  const round = createDeferred<void>()
  const load = async () => async () => (await round.promise, { result: KEPT, adapter: ADAPTER })
  await stoppedRun(worldOf(t, 'max', { load }), round.resolve)
})

test('its stop refuses a run at once, the device, its work or the code still on its way', async (t) => {
  for (const held of ['granted', 'flushed', 'arrival'] as const) {
    const hold = createDeferred<void>()
    const made: Made = {}
    made[held] = hold.promise
    const world = worldOf(t, 'max', made)
    let refused: { code?: string } | undefined
    world.quality.benchmark().catch((error: { code?: string }) => (refused = error))
    await settle()
    world.modules.page.set('benchmark', false)
    await settle()
    assert.equal(refused?.code, 'MODULE_OFF', `refused while held by its ${held}`)
    hold.resolve()
    await settle()
    const fetched = held === 'arrival' ? 1 : 0
    assert.deepEqual([world.asked.loads, world.asked.workers], [fetched, 0], 'nothing more after')
  }
})

test('a run its stop ended is asked again: a measure of its own, started once the stopped one ended', async (t) => {
  const round = createDeferred<void>()
  let loads = 0
  const found = { result: KEPT, adapter: ADAPTER }
  const load = async () => (loads++, async () => (await round.promise, found))
  const world = worldOf(t, 'max', { load })
  const ended = world.quality.benchmark()
  await settle() // its measure in its last graphics round, which no stop recalls
  world.modules.page.set('benchmark', false)
  world.modules.page.set('benchmark', true)
  const again = world.quality.benchmark()
  await assert.rejects(ended, OFF)
  await settle()
  assert.equal(loads, 1, 'the new measure waits while the stopped one’s round runs on the device')
  round.resolve()
  assert.equal((await again).gpuIndex, 30, 'measured anew')
  assert.equal(loads, 2, 'its code asked again: the stopped measure joined by none')
})

/** Two worlds of a page drawing on one device, waiting on one measure, under way while the
 *  first's worker holds its first test. */
async function sharedRun(t: TestContext) {
  const store = createPageStore()
  const first = worldOf(t, 'max', { store, holds: true })
  const second = worldOf(t, 'max', { store, device: first.device })
  const runs = [first.quality.benchmark()]
  await settle()
  runs.push(second.quality.benchmark())
  await settle()
  assert.deepEqual([first.asked.loads, second.asked.loads], [1, 0], 'one measure for the two')
  return { first, second, runs }
}

test('a measure two worlds share goes on for the one whose module runs', async (t) => {
  const { first, runs } = await sharedRun(t)
  first.modules.page.set('benchmark', false)
  await assert.rejects(runs[0], OFF)
  first.worker.answer()
  assert.ok((await runs[1]).cpuIndex, 'the second world measured')
  assert.equal(first.worker.terminated, true)
})

test('a measure two worlds share ends at once for the one whose module stops', async (t) => {
  const { first, second, runs } = await sharedRun(t)
  second.modules.page.set('benchmark', false)
  first.worker.answer()
  await assert.rejects(runs[1], OFF)
  assert.equal(second.quality.hardware, null, 'nothing drawn by the world switched off')
  assert.ok((await runs[0]).cpuIndex, 'the first world measured')
})

test('a world on another device of the adapter joins no measure: its own runs there, after', async (t) => {
  const store = createPageStore()
  const first = worldOf(t, 'max', { store, holds: true })
  const second = worldOf(t, 'max', { store })
  const runs = [first.quality.benchmark()]
  await settle()
  runs.push(second.quality.benchmark())
  await settle()
  assert.equal(second.asked.loads, 0, 'its measure waits for the first one to end')
  // The first world leaves: the page may give its device back.
  first.modules.page.set('benchmark', false)
  first.worker.answer()
  await assert.rejects(runs[0], OFF)
  assert.ok((await runs[1]).cpuIndex, 'the second world measured')
  const { loads, workers } = second.asked
  assert.deepEqual([loads, workers], [1, 1], 'its own measure, with its own code, on its device')
})
