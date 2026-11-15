// The hardware benchmark is a module, on by default: a world that says nothing of it measures as it
// always did — under 'auto' with nothing kept for its adapter, one run before its decision, its code
// asked once and its worker started once —; off, the machine is never measured: no code asked, no
// worker started, 'auto' reading the result kept for the adapter, else every group at max, and a
// run asked refused (MODULE_OFF) before anything is fetched. Its stop ends a run under way wherever
// it stands, its worker terminated and nothing kept; its start starts none.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { BENCHMARK_MODULE } from '../../../../sdk-core/src/modules/benchmark/descriptor.ts'
import {
  adapterKey,
  type HardwareBenchmarkResult,
} from '../../../../sdk-core/src/modules/benchmark/benchmarkResult.ts'
import { QUALITY_GROUPS } from '../../../../sdk-core/src/runtime/renderSettings.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { quality } from '../../session/world/quality.fixture.ts'
import { benchmarkLife, createPageStore, worldBenchmark } from './benchmarkSource.ts'
import { runHardwareBenchmark } from './hardwareBenchmark.ts'

const INFO = { vendor: 'v', architecture: 'a', device: 'module', description: 'x' }
const ADAPTER = adapterKey(INFO)

/** What an earlier visit found on this machine: indices that give every group `balanced`. */
const KEPT: HardwareBenchmarkResult = {
  cpuIndex: 40,
  gpuIndex: 30,
  cpuSteps: [],
  gpuSteps: [],
  workScale: 10,
  gpuWorkScale: 10,
  gpuMultiplier: 1,
}

/** The refusal of a run while the module is off, the page's word holding it so. */
const OFF = {
  code: 'MODULE_OFF',
  message:
    "world.quality.benchmark() asks the benchmark module: turn it on first (world.modules.set('benchmark', true)).",
}

/** Every microtask the run's steps queue, run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

/** A promise held until `open`. */
function gate() {
  let open = () => {}
  const promise = new Promise<void>((resolve) => (open = resolve))
  return { promise, open: () => open() }
}

/** The processor tests' worker: each test run answered at once, but the first held until `answer`
 *  where `holds` — a measure under way while it holds. */
function heldWorker(holds: boolean) {
  let held = () => {}
  const worker = {
    posted: 0,
    terminated: false,
    onmessage: null as ((event: { data: unknown }) => void) | null,
    onerror: null,
    onmessageerror: null,
    postMessage() {
      const reply = () => worker.onmessage?.({ data: { total: 0.05 } })
      if (worker.posted++ === 0 && holds) held = reply
      else queueMicrotask(reply)
    },
    answer: () => held(),
    terminate: () => void (worker.terminated = true),
  }
  return worker
}

/** What a world's benchmark asked: its code fetched, its workers started. */
type Asked = { loads: number; workers: number }

/** The benchmark family as a page fetches it, counted, its arrival held by `arrival`: the run
 *  itself, its worker `worker`, on the world's device. */
const familyOf =
  (asked: Asked, worker: ReturnType<typeof heldWorker>, arrival?: Promise<void>) => async () => {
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

/** How a world of a test is made: its preset, the page's store, its device's grant, the family's
 *  code (the counted run by default) and its arrival, whether its worker holds its first test. */
type Made = {
  store?: ReturnType<typeof createPageStore>
  granted?: Promise<void>
  load?: () => Promise<typeof runHardwareBenchmark>
  arrival?: Promise<void>
  holds?: boolean
}

/** A world's benchmark under its modules, its quality under `preset`: what the world's parts make
 *  of it on a device that states its adapter and times nothing on the GPU. */
function worldOf(t: TestContext, preset: 'auto' | 'max', made: Made = {}) {
  const { store = createPageStore(), granted = Promise.resolve(), holds = false } = made
  const asked: Asked = { loads: 0, workers: 0 }
  const worker = heldWorker(holds)
  const life = benchmarkLife(() => modules.page.state('benchmark'))
  const modules = createWorldModules({ canvas: {} as never, changed: () => {}, benchmark: life })
  t.after(() => modules.dispose())
  const drawing = {
    features: new Set(),
    adapterInfo: INFO,
    queue: { onSubmittedWorkDone: async () => {} },
  }
  const load = made.load ?? familyOf(asked, worker, made.arrival)
  const disposal = new AbortController()
  const source = worldBenchmark(
    { pending: granted, gpuDevice: drawing as unknown as GPUDevice },
    life,
    store,
    load,
  )(disposal.signal)
  const dispose = () => disposal.abort(new Error('WORLD_DISPOSED'))
  return { ...quality({ preset }, undefined, source), modules, asked, worker, source, dispose }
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
  const grant = gate()
  const world = worldOf(t, 'max', { granted: grant.promise })
  await stoppedRun(world, grant.open)
  assert.deepEqual([world.asked.loads, world.asked.workers], [0, 0])
})

test('stopped while its code arrives: no worker started', async (t) => {
  const arrival = gate()
  const world = worldOf(t, 'max', { arrival: arrival.promise })
  await stoppedRun(world, arrival.open)
  assert.deepEqual([world.asked.loads, world.asked.workers], [1, 0])
})

test('stopped during the processor tests: its worker terminated, no test run after', async (t) => {
  const world = worldOf(t, 'max', { holds: true })
  await stoppedRun(world, world.worker.answer)
  const { asked, worker } = world
  assert.deepEqual([asked.loads, asked.workers, worker.posted, worker.terminated], [1, 1, 1, true])
})

test('the world disposed stops its run as the module’s stop does: no worker started', async (t) => {
  const arrival = gate()
  const world = worldOf(t, 'max', { arrival: arrival.promise })
  const run = world.quality.benchmark()
  await settle()
  world.dispose()
  arrival.open()
  await assert.rejects(run, /WORLD_DISPOSED/)
  assert.deepEqual([world.asked.loads, world.asked.workers], [1, 0])
})

test('stopped during the last graphics round, which the device cannot recall: nothing kept', async (t) => {
  const round = gate()
  const load = async () => async () => (await round.promise, { result: KEPT, adapter: ADAPTER })
  await stoppedRun(worldOf(t, 'max', { load }), round.open)
})
