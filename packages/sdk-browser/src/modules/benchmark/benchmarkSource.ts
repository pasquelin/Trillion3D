import {
  keptRecord,
  keptResult,
  type HardwareBenchmarkResult,
} from '../../../../sdk-core/src/modules/benchmark/benchmarkResult.ts'
import { moduleOff } from '../../../../sdk-core/src/contracts/errorCodes.ts'
import type { ModuleState } from '../../../../sdk-core/src/modules/descriptor.ts'
import { gpuCapsOf } from '../../gpu/core/gpuCaps.ts'
import { families } from '../../session/host/families.ts'
import type { BenchmarkLife } from '../../session/world/worldModules.ts'

/** What a run of the hardware benchmark asks: its work, a whole number from 1 to 1000 (10 by
 *  default: ten runs of each processor test, and graphics passes at ten times their base work, a
 *  few seconds of the device's work), and the factors the processor and graphics indices are
 *  multiplied by (1 by default). */
export interface HardwareBenchmarkOptions {
  /** The work of the run, a whole number from 1 to 1000; 10 by default. */
  workScale?: number
  /** The factor the processor index is multiplied by; 1 by default. */
  cpuMultiplier?: number
  /** The factor the graphics index is multiplied by; 1 by default. */
  gpuMultiplier?: number
}

/** Where the world's quality finds the benchmark: the result kept for the world's adapter, and a
 *  run, which keeps what it finds. */
export type QualityBenchmark = {
  saved(): Promise<HardwareBenchmarkResult | null>
  run(options?: HardwareBenchmarkOptions): Promise<HardwareBenchmarkResult>
}

/** What a result is kept in: the origin's local storage where the page grants it. */
type ResultStore = Pick<Storage, 'getItem' | 'setItem'>

/** Where a result is kept between visits, under this key: one record, its version and adapter
 *  with it (`keptRecord`). */
const STORE = 'trillion3d.hardwareBenchmark'

/**
 * @internal The store of a page's results: what the page keeps in memory — the same source for every world of the page — and, where it has one, in its local storage, which survives the
 * visit. A result is read from the local storage when it holds one, else from the memory; a local storage that is absent, refuses or is full (a private window, a quota)
 * leaves the memory, so a second world never measures again. `createPageStore` makes one with a memory of its own, which a test isolates.
 */
export function createPageStore(): () => ResultStore {
  const memory = new Map<string, string>()
  const store: ResultStore = {
    getItem(key) {
      try {
        const kept = globalThis.localStorage?.getItem(key)
        if (kept != null) return kept
      } catch {
        /* No local storage to read: the memory answers. */
      }
      return memory.get(key) ?? null
    },
    setItem(key, value) {
      memory.set(key, value)
      try {
        globalThis.localStorage?.setItem(key, value)
      } catch {
        /* Kept in memory alone: the next visit measures again. */
      }
    },
  }
  return () => store
}

/** The page's own store, shared by its worlds. */
const pageStore = createPageStore()

/** The runs in flight, by adapter: shared by every world of the page. */
const measuring = new Map<string, Promise<HardwareBenchmarkResult>>()

/** The run, from its own family (`families.benchmark`): a page that never asks downloads none. */
const loadRun = () => families.benchmark.load().then((module) => module.runHardwareBenchmark)

/** The call a run answers, which the quality's `'auto'` makes too: what a refusal names. */
const RUN_CALL = 'world.quality.benchmark()'

/** The benchmark's life in a world as its runs read it: the module's stop (`BenchmarkLife`), and
 *  the signal a run asked now stops by. */
type BenchmarkRuns = BenchmarkLife & { signal(): AbortSignal }

/**
 * The benchmark module's life in a world (`BenchmarkLife`), its state read by `state`
 * (`world.modules.state('benchmark')`): `signal` gives the signal a run asked now stops by, and
 * refuses the run while the module is off (`MODULE_OFF`, naming how the source that holds it off
 * switches it on), before anything is waited for or fetched; `stop`, the module's, ends every run
 * under way with that refusal — its worker terminated, nothing kept. Its start starts nothing: a run
 * the module's stop ended is asked again by the page, never resumed.
 */
export function benchmarkLife(state: () => ModuleState): BenchmarkRuns {
  let runs = new AbortController()
  return {
    signal(): AbortSignal {
      const { enabled, by } = state()
      if (!enabled) throw moduleOff(RUN_CALL, 'benchmark', by)
      return runs.signal
    },
    stop() {
      runs.abort(moduleOff(RUN_CALL, 'benchmark', state().by))
      runs = new AbortController()
    },
  }
}

/**
 * The page's benchmark for a world drawing on `device` (`undefined` while none is granted), stopped
 * by `signal` when the world is disposed and by its module's stop (`life`). `saved` reads the result
 * kept for the device's adapter, the module on or off; `run`, refused while the module is off, waits
 * for the device's work to finish — the reference flushes its renderer first —, runs the benchmark
 * (one run at a time) and keeps its result for that adapter (`createPageStore`). A store the caller hands in and refuses keeps nothing.
 */
function pageBenchmark(
  device: () => Promise<GPUDevice | undefined>,
  signal: AbortSignal,
  life: BenchmarkRuns,
  store: () => ResultStore | null = pageStore,
  load = loadRun,
): QualityBenchmark {
  const run = async (options: HardwareBenchmarkOptions | undefined, stopped: AbortSignal) => {
    const drawing = await device()
    await drawing?.queue.onSubmittedWorkDone()
    // A run stopped meanwhile fetches no code, and starts no worker once its code has come.
    stopped.throwIfAborted()
    const measure = await load()
    stopped.throwIfAborted()
    // On the device the world draws with, as the reference's benchmark runs on its renderer's: no device of its own to make and give back.
    const { result, adapter } = await measure(options, stopped, undefined, drawing)
    // Stopped while its last graphics round ran, which the device cannot recall: kept for none.
    stopped.throwIfAborted()
    // An adapter the device does not state is kept for none: it could be any other one (`GpuCaps.adapter`).
    if (adapter === undefined) return result
    try {
      store()?.setItem(STORE, JSON.stringify(keptRecord(result, adapter)))
    } catch {
      /* A store that refuses the record keeps nothing: the next visit measures again. */
    }
    return result
  }
  return {
    async saved() {
      const drawing = await device()
      if (!drawing || signal.aborted) return null
      // No result is read for an adapter the device does not state: it would be every unknown adapter's.
      const { adapter } = gpuCapsOf(drawing)
      if (adapter === undefined) return null
      try {
        return keptResult(JSON.parse(store()?.getItem(STORE) ?? 'null'), adapter)
      } catch {
        return null
      }
    },
    async run(options) {
      // Refused while the module is off, before the device is waited for; stopped by its stop or
      // the world's disposal.
      const stopped = AbortSignal.any([signal, life.signal()])
      // One run at a time for an adapter, whichever world asks: a second world meets the first one's.
      const drawing = await device()
      const key = (drawing && gpuCapsOf(drawing).adapter) || ''
      let running = measuring.get(key)
      if (!running) {
        running = run(options, stopped).finally(() => measuring.delete(key))
        measuring.set(key, running)
      }
      return running
    },
  }
}

/** The benchmark of a world drawing on the device `device` holds (`device.ts`), its runs held by
 *  its module's life `life` (`benchmarkLife`): it reads that device's adapter once the grant asked
 *  last settles; `store` and `load` stand for the page's. */
export const worldBenchmark =
  (
    device: { readonly pending: Promise<unknown>; readonly gpuDevice: GPUDevice | undefined },
    life: BenchmarkRuns,
    store = pageStore,
    load = loadRun,
  ) =>
  (signal: AbortSignal) =>
    pageBenchmark(
      () =>
        device.pending.then(
          () => device.gpuDevice,
          () => undefined,
        ),
      signal,
      life,
      store,
      load,
    )
