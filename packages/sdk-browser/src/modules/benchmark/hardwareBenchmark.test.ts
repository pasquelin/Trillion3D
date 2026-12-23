import { idleRuntime } from '../../session/world/switches.fixture.ts'
import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { test } from 'node:test'
import type { HardwareBenchmarkResult } from '../../../../sdk-core/src/modules/benchmark/benchmarkResult.ts'
import {
  BENCHMARK_MILLISECONDS,
  GPU_BENCHMARK_ITERATIONS,
  GPU_METHODS,
  iterationWorkScale,
} from '../../../../sdk-core/src/modules/benchmark/hardwareBenchmark.ts'
import { runHardwareBenchmark } from './hardwareBenchmark.ts'
import { benchmarkLife, createPageStore, worldBenchmark } from './benchmarkSource.ts'
import { fakeWorker } from './benchmark.fixture.ts'
import { worldSwitches } from '../../session/world/switches.ts'

const INFO = { vendor: 'v', architecture: 'a', device: 'd', description: 'x' }

/** The life of a world whose benchmark module runs. */
const RUNNING = benchmarkLife(
  () => ({ enabled: true, by: 'default', parts: {} }),
  () => false,
)

/** A device with no GPU timestamps, which counts its own destruction. */
function fakeDevice() {
  const device = {
    destroyed: false,
    features: new Set<string>(),
    adapterInfo: INFO,
    queue: { onSubmittedWorkDone: async () => {} },
    destroy: () => void (device.destroyed = true),
  }
  return device
}

const needs = (worker: ReturnType<typeof fakeWorker>, device = fakeDevice()) => ({
  worker: () => worker as unknown as Worker,
  device: async () => device as unknown as GPUDevice,
})

test('the processor tests run in the worker, each run timed there, and its index is weighted', async () => {
  const worker = fakeWorker(0.05),
    device = fakeDevice()
  const { result, adapter } = await runHardwareBenchmark(
    { workScale: 2 },
    undefined,
    needs(worker, device),
  )
  assert.equal(worker.posted, 4, 'two runs of each test')
  const steps = [(100 * 0.0123) / 0.05, (100 * 0.0264) / 0.05]
  assert.deepEqual(result.cpuSteps, steps)
  assert.ok(Math.abs(result.cpuIndex! - (steps[0] + 1.5 * steps[1]) / 2.5) < 1e-9)
  assert.equal(result.gpuIndex, null, 'no GPU timestamps: no graphics index')
  assert.equal(adapter, 'v|a|d|x')
  assert.ok(worker.terminated && device.destroyed, 'the worker and the device given back')
})

test('a worker that fails, or none, leaves the processor index out: nothing runs on the page', async () => {
  const failing = fakeWorker('fails')
  const { result } = await runHardwareBenchmark({}, undefined, needs(failing))
  assert.equal(result.cpuIndex, null)
  assert.equal(failing.posted, 1, 'no second run, no run on the page')
  const none = { ...needs(fakeWorker(1)), worker: () => assert.fail('refused') as never }
  assert.equal((await runHardwareBenchmark({}, undefined, none)).result.cpuIndex, null)
})

test('a stopped run is refused, its worker given back, no device asked', async () => {
  const worker = fakeWorker(0.05),
    stop = new AbortController()
  let asked = false
  const run = runHardwareBenchmark({}, stop.signal, {
    worker: () => worker as unknown as Worker,
    device: async () => ((asked = true), fakeDevice() as unknown as GPUDevice),
  })
  stop.abort(new Error('disposed'))
  await assert.rejects(run, /disposed/)
  assert.ok(worker.terminated)
  assert.equal(asked, false)
  await assert.rejects(runHardwareBenchmark({ workScale: 2.5 }), /HARDWARE_BENCHMARK_OPTIONS/)
})

test('a measure leaves its stop as it found it: no processor test run still waits on it', async () => {
  const stop = new AbortController()
  await runHardwareBenchmark({ workScale: 3 }, stop.signal, needs(fakeWorker(0.05)))
  const listeners = getEventListeners(stop.signal, 'abort').length
  assert.ok(listeners <= 1, `${listeners} listeners left on the stop after six runs`)
  // Each wait the stop still holds is told at the abort, and refuses with the stop's reason.
  let told = 0
  Object.defineProperty(stop.signal, 'reason', { get: () => (told++, undefined) })
  stop.abort()
  assert.equal(told, 0, `${told} of the six runs still waited on the stop`)
})

const kept: HardwareBenchmarkResult = {
  cpuIndex: 40,
  gpuIndex: 90,
  cpuSteps: [],
  gpuSteps: [],
  workScale: 10,
  gpuWorkScale: 1000,
  gpuMultiplier: 1,
}

/** The benchmark of a world drawing on `drawing`, its first image shown — the run `'auto'` makes
 *  measures at once —, kept by `store`, its code `load`, stopped by `signal`. */
const shownBenchmark = (
  drawing: unknown,
  store: Parameters<typeof worldBenchmark>[3],
  load: Parameters<typeof worldBenchmark>[4],
  signal = new AbortController().signal,
) =>
  worldBenchmark(
    { pending: Promise.resolve(), gpuDevice: drawing as GPUDevice | undefined },
    RUNNING,
    async () => {},
    store,
    load,
  )(signal)

/** A store in memory, or one that refuses every access. */
function memoryStore(refuses = false) {
  const items = new Map<string, string>()
  const refuse = () => {
    throw new Error('SecurityError')
  }
  return {
    items,
    visit: 'memory',
    getItem: (key: string) => (refuses ? refuse() : (items.get(key) ?? null)),
    setItem: (key: string, value: string) => void (refuses ? refuse() : items.set(key, value)),
  }
}

test('a run keeps its result for its adapter; another adapter, a refused store or a disposed world reads none', async () => {
  const store = memoryStore()
  let flushed = 0
  const device = { ...fakeDevice(), queue: { onSubmittedWorkDone: async () => void flushed++ } }
  const load = async () => async () => ({ result: kept, adapter: 'v|a|d|x' })
  /** The benchmark of a world drawing on `drawing`, kept in `into`, stopped by `signal`. */
  const made = (drawing: unknown, into = store, signal?: AbortSignal) =>
    shownBenchmark(drawing, () => into, load, signal)
  const source = made(device)
  assert.equal(await source.saved(), null, 'nothing kept yet')
  assert.deepEqual(await source.run(), kept)
  assert.equal(flushed, 1, 'the world’s device has finished its work first')
  assert.deepEqual(await source.saved(), kept)
  const other = { ...device, adapterInfo: { ...INFO, device: 'e' } }
  assert.equal(await made(other).saved(), null, 'another GPU measures again')
  const refused = made(device, memoryStore(true))
  assert.equal(await refused.saved(), null)
  assert.deepEqual(await refused.run(), kept, 'a refused store keeps nothing, the run answers')
  const stop = new AbortController()
  stop.abort()
  assert.equal(await made(device, store, stop.signal).saved(), null, 'a disposed world')
  assert.equal(await made(undefined).saved(), null, 'no device granted')
})

test('the benchmark writes no scale: the display’s default stays, a page’s scale holds; dispose stops its run', async () => {
  const runtime = idleRuntime()
  let signal: AbortSignal | undefined
  const source = (given: AbortSignal) => {
    signal = given
    return { saved: async () => kept, run: async () => kept }
  }
  const made = (options: Parameters<typeof worldSwitches>[0]) =>
    worldSwitches(options, () => runtime, { last: null }, source)
  const free = made({ quality: { preset: 'auto' } })
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(free.held.renderScale, undefined, 'graphics 90: the display’s default, as before it')
  free.quality.preset = 'max'
  assert.equal(free.held.renderScale, undefined, 'out of auto, the same default')
  const asked = made({ renderScale: 0.6, quality: { preset: 'auto' } })
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(asked.held.renderScale, 0.6, 'the page’s scale holds')
  const later = made({})
  later.renderScale = 0.5
  await later.quality.benchmark()
  assert.equal(later.held.renderScale, 0.5, 'a scale written since holds too')
  later.dispose()
  assert.equal(signal?.aborted, true)
})

test('two worlds of a page measure once: the result is kept in the process where the page has no local storage', async () => {
  const device = { ...fakeDevice(), queue: { onSubmittedWorkDone: async () => {} } }
  let measured = 0
  // The page's store with a memory of its own: no other test meets this result.
  const pageStore = createPageStore()
  const load = async () => async () => (measured++, { result: kept, adapter: 'v|a|process|x' })
  const adapterInfo = { ...INFO, device: 'process' }
  const world = () => shownBenchmark({ ...device, adapterInfo }, pageStore, load)
  const first = world()
  assert.equal(await first.saved(), null, 'nothing kept yet')
  await first.run()
  const second = world()
  assert.deepEqual(await second.saved(), kept, 'the second world reads what the first kept')
  assert.equal(measured, 1, 'one benchmark for the two worlds')
})

test('on the world’s own device the benchmark makes none and destroys none', async () => {
  const shared = fakeDevice()
  const asked = {
    worker: () => fakeWorker(1) as unknown as Worker,
    device: async () => assert.fail('no device of its own') as never,
  }
  const { adapter } = await runHardwareBenchmark(
    {},
    undefined,
    asked,
    shared as unknown as GPUDevice,
  )
  assert.equal(adapter, 'v|a|d|x')
  assert.ok(!shared.destroyed, 'the session still draws with it')
})

/** A clock in milliseconds that only the fakes move. */
type FakeClock = { now: number }

/**
 * Graphics tests on a device whose timestamps step by `step` µs — a browser's coarse clock —, each
 * unit of work taking `unitMs` of `clock`, the long pass 100 ms: what each run was asked (its scale)
 * and ran (its iterations) is counted.
 */
function timedGraphics(clock: FakeClock, unitMs: number, step = 100n) {
  const runs: { scale: number; iterations: number }[] = []
  const tests = {
    async run(scale: number, warms: boolean, more: (iteration: number) => boolean) {
      if (warms) clock.now += 100
      let iterations = 0,
        seconds = 0
      while (iterations < GPU_BENCHMARK_ITERATIONS && more(iterations)) {
        const ms = unitMs * iterationWorkScale(iterations++, scale)
        clock.now += ms
        seconds += ms / 1000
      }
      runs.push({ scale, iterations })
      const stamps = new BigUint64Array(1 + 2 * iterations * GPU_METHODS.length).map(
        (_, i) => BigInt(i) * step * 1000n,
      )
      const share = seconds / GPU_METHODS.length
      const measures = GPU_METHODS.map(() => ({ total: share, normalized: unitMs / 1e6 }))
      return { measures, stamps, iterations }
    },
    destroy() {},
  }
  return { runs, graphics: async () => tests as never }
}

/** The processor tests' worker, each run taking `ms` of `clock`. */
function timedWorker(clock: FakeClock, ms: number) {
  const worker = fakeWorker(0.05)
  const post = worker.postMessage.bind(worker)
  worker.postMessage = () => {
    clock.now += ms
    post()
  }
  return worker
}

/** A run on a device with GPU timestamps, its time read on `clock`. */
async function timedRun(clock: FakeClock, cpuMs: number, unitMs: number) {
  const device = { ...fakeDevice(), features: new Set(['timestamp-query']) }
  const worker = timedWorker(clock, cpuMs)
  const { runs, graphics } = timedGraphics(clock, unitMs)
  const asked = { ...needs(worker, device), clock: () => clock.now, graphics }
  const { result } = await runHardwareBenchmark({}, undefined, asked)
  return { result, runs, worker }
}

test('a run on a coarse clock ends within its bound: the stepped work kept, its iterations cut', async () => {
  // A 100 µs clock steps the work to 1000; 70 iterations of it would take 20 s on this device.
  const clock = { now: 0 }
  const unitMs = 20_000 / (1000 * 311.5)
  const { result, runs } = await timedRun(clock, 0, unitMs)
  assert.ok(clock.now <= BENCHMARK_MILLISECONDS, `${clock.now} ms`)
  assert.equal(runs[0].iterations, 70, 'the probe, whole')
  assert.equal(runs[1].scale, 1000, 'the work stepped up for the coarse clock')
  assert.ok(runs[1].iterations >= 3 && runs[1].iterations < 70, `${runs[1].iterations} iterations`)
  assert.equal(result.gpuWorkScale, 1000)
  assert.ok(result.gpuIndex! > 0, 'measured')
})

test('a device too slow for the stepped work in its bound measures at the work that fits; a slow processor runs fewer tests', async () => {
  const clock = { now: 0 }
  const { result, runs, worker } = await timedRun(clock, 100, 5)
  assert.ok(clock.now <= BENCHMARK_MILLISECONDS, `${clock.now} ms`)
  assert.equal(worker.posted, 8, 'four runs of each processor test in its 750 ms, not ten')
  assert.deepEqual(result.cpuSteps, [(100 * 0.0123) / 0.05, (100 * 0.0264) / 0.05])
  assert.ok(runs[0].iterations < 70, 'the probe cut to its third')
  assert.ok(runs[1].scale < 1000 && Number.isInteger(runs[1].scale), `scale ${runs[1].scale}`)
  assert.ok(runs[1].iterations >= 3, `${runs[1].iterations} iterations`)
  assert.equal(result.gpuWorkScale, runs[1].scale, 'kept whole')
  assert.ok(result.gpuIndex! > 0)
})

test('a fast device runs the whole series at the stepped work, within its bound', async () => {
  const clock = { now: 0 }
  const { runs } = await timedRun(clock, 0, 1e-4)
  assert.deepEqual(runs[1], { scale: 1000, iterations: 70 })
  assert.ok(clock.now <= BENCHMARK_MILLISECONDS)
})
