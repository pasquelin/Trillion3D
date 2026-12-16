// The worlds the benchmark module's tests make: a world's benchmark under its modules and its
// quality, on a device that states its adapter, its family counted and held where a test asks.
import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { adapterKey } from '../../../../sdk-core/src/modules/benchmark/benchmarkResult.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { quality } from '../../session/world/quality.fixture.ts'
import { KEPT, fakeWorker } from './benchmark.fixture.ts'
import { benchmarkLife, createPageStore, worldBenchmark } from './benchmarkSource.ts'
import { runHardwareBenchmark } from './hardwareBenchmark.ts'

export const INFO = { vendor: 'v', architecture: 'a', device: 'module', description: 'x' }
export const ADAPTER = adapterKey(INFO)

/** The family's code whose run answers the kept result on the module's adapter, once `held` lets
 *  it where it is given. */
export const keptLoad = (held?: Promise<void>) => async () => async () => {
  if (held) await held
  return { result: KEPT, adapter: ADAPTER }
}

/** The refusal of a run while the module is off, the page's word holding it so. */
export const OFF = {
  code: 'MODULE_OFF',
  message:
    "world.quality.benchmark() asks the benchmark module: turn it on first (world.modules.set('benchmark', true)).",
}

/** Every microtask the run's steps queue, run. */
export const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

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
 *  (the counted run by default) and its arrival, whether its worker holds its first test, and its
 *  first image shown (at once by default). */
export type Made = {
  store?: ReturnType<typeof createPageStore>
  shown?: Promise<void>
  device?: object
  granted?: Promise<void>
  flushed?: Promise<void>
  load?: () => Promise<typeof runHardwareBenchmark>
  arrival?: Promise<void>
  holds?: boolean
}

/** A world's benchmark under its modules, its quality under `preset`: what the world's parts make
 *  of it on a device that states its adapter and times nothing on the GPU. */
export function worldOf(t: TestContext, preset: 'auto' | 'max', made: Made = {}) {
  const { store = createPageStore(), granted = Promise.resolve(), holds = false } = made
  const asked: Asked = { loads: 0, workers: 0 }
  const worker = fakeWorker(0.05, holds)
  const disposal = new AbortController()
  const life = benchmarkLife(
    () => modules.page.state('benchmark'),
    () => disposal.signal.aborted,
  )
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { benchmark: life },
  })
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
    () => made.shown ?? Promise.resolve(),
    store,
    load,
  )(disposal.signal)
  const dispose = () => disposal.abort(new Error('WORLD_DISPOSED'))
  const parts = { modules, asked, worker, source, dispose, device: drawing }
  return { ...quality({ preset }, undefined, source), ...parts }
}
