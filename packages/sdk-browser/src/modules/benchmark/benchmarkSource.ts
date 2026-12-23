import {
  SMOOTH_CPU_INDEX,
  keptRecord,
  keptResult,
  type HardwareBenchmarkResult,
} from '../../../../sdk-core/src/modules/benchmark/benchmarkResult.ts'
import { moduleOff } from '../../../../sdk-core/src/contracts/errorCodes.ts'
import type { ModuleState } from '../../../../sdk-core/src/modules/descriptor.ts'
import { ABANDONED } from '../../../../sdk-core/src/runtime/abandoned.ts'
import { waitShared, waited, type SharedRead } from '../../../../sdk-core/src/runtime/sharedRead.ts'
import { gpuCapsOf } from '../../gpu/core/gpuCaps.ts'
import { families } from '../../session/host/families.ts'
import type { BenchmarkLife } from '../../session/world/worldModules.ts'
import { pageShown } from '../../session/world/pageLeave.ts'

/** What a run of the hardware benchmark asks: its work, a whole number from 1 to 1000 (10 by
 *  default: ten runs of each processor test, and graphics passes at ten times their base work), and
 *  the factors the processor and graphics indices are multiplied by (1 by default). Whatever the
 *  work, a run ends within `BENCHMARK_MILLISECONDS` (3 s), its tests cut to what fits. */
export interface HardwareBenchmarkOptions {
  /** The work of the run, a whole number from 1 to 1000; 10 by default. */
  workScale?: number
  /** The factor the processor index is multiplied by; 1 by default. */
  cpuMultiplier?: number
  /** The factor the graphics index is multiplied by; 1 by default. */
  gpuMultiplier?: number
}

/** Where the world's quality finds the benchmark: the result kept for the world's adapter, and a
 *  run, which keeps what it finds — or, asked with `known` (the run `'auto'` makes), measures only
 *  once the world's first image is shown, and nothing where a result is there by then: the one the
 *  world knows (`known`), kept or not, the one kept for its adapter, or what the measure of the
 *  adapter it waited for just found on another device. A run that cannot start (the module off,
 *  the world disposed) throws as it is asked: `'auto'` knows then that none measures, before the
 *  world's first image. */
export type QualityBenchmark = {
  saved(): Promise<HardwareBenchmarkResult | null>
  run(
    options?: HardwareBenchmarkOptions,
    known?: () => HardwareBenchmarkResult | null,
  ): Promise<HardwareBenchmarkResult>
}

/** What a result is kept in: the origin's local storage where the page grants it. */
type ResultStore = Pick<Storage, 'getItem'> & {
  /** Keeps `value` under `key`: between visits where it `lasts` (the default), else for the page alone. */
  setItem(key: string, value: string, lasts?: boolean): void
}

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
    setItem(key, value, lasts = true) {
      memory.set(key, value)
      try {
        // Kept for the page alone, it takes the place of what an earlier visit left.
        if (lasts) globalThis.localStorage?.setItem(key, value)
        else globalThis.localStorage?.removeItem(key)
      } catch {
        /* Kept in memory alone: the next visit measures again. */
      }
    },
  }
  return () => store
}

/** The page's own store, shared by its worlds. */
const pageStore = createPageStore()

/** The run, from its own family (`families.benchmark`): a page that never asks downloads none. */
const loadRun = () => families.benchmark.load().then((module) => module.runHardwareBenchmark)

/** A measure on one device, which every world of the page drawing on it that asks it waits on
 *  (`waitShared`), each under its own stop, on a stop of its own that the last of them to leave
 *  aborts. */
type Measure = SharedRead<HardwareBenchmarkResult> & { stop: AbortController }

/** The measures in flight, by device: shared by every world of the page that draws on it — never
 *  by a world on another device, which that measure's first asker may give back. One leaves the
 *  moment its stop aborts, so the next run asked starts a measure of its own, never a stopped
 *  one. */
const measuring = new Map<GPUDevice | undefined, Measure>()

/** The end of the last measure started for each adapter, stopped or not, whichever device it ran
 *  on, with what it found (`undefined` where it found nothing): the next one starts after it
 *  (`measureOn`). */
const ends = new Map<string, Promise<HardwareBenchmarkResult | undefined>>()

/** What a measure runs on: the device the world draws with (`undefined` while none is granted),
 *  the store its result is kept in, its code, and whether what the measure before it found
 *  answers it (`found`). */
type MeasureNeeds = {
  drawing: GPUDevice | undefined
  store: () => ResultStore | null
  load: typeof loadRun
  found: boolean
}

/**
 * One measure on `drawing`, stopped by `stopped`, once the measure of the adapter before it ended
 * (`before`): it waits for the device's work to finish, fetches its code, runs the benchmark on
 * that device and keeps its result for the adapter (`createPageStore`), for the page alone where the
 * processor reads under `SMOOTH_CPU_INDEX`. A store that refuses keeps nothing.
 */
async function measureOn(
  { drawing, store, load, found }: MeasureNeeds,
  options: HardwareBenchmarkOptions | undefined,
  stopped: AbortSignal,
  before: Promise<HardwareBenchmarkResult | undefined> | undefined,
) {
  // One measure at a time on an adapter, a stopped one included until it ends: its graphics round
  // under way cannot be recalled, and its submits after the flush would be timed with this one's.
  const previous = await before
  // Stopped meanwhile, it leaves the device's queue as it stands.
  stopped.throwIfAborted()
  // What the measure before it just found on the adapter answers a run that takes it: one measure
  // for the worlds of a page, whatever device each draws on.
  if (found && previous) return previous
  await drawing?.queue.onSubmittedWorkDone()
  // A measure stopped meanwhile fetches no code, and starts no worker once its code has come.
  stopped.throwIfAborted()
  const measure = await waited(load(), stopped)
  stopped.throwIfAborted()
  // On the device the world draws with: no device of its own to make and give back.
  const { result, adapter } = await measure(options, stopped, undefined, drawing)
  // Stopped while its last graphics round ran, which the device cannot recall: kept for none.
  stopped.throwIfAborted()
  // An adapter the device does not state is kept for none: it could be any other one (`GpuCaps.adapter`).
  if (adapter === undefined) return result
  // So low a processor index switches the shadows off, and other work on the machine may have made
  // it: the next visit measures again rather than read it.
  const lasts = result.cpuIndex === null || result.cpuIndex >= SMOOTH_CPU_INDEX
  try {
    store()?.setItem(STORE, JSON.stringify(keptRecord(result, adapter)), lasts)
  } catch {
    /* A store that refuses the record keeps nothing: the next visit measures again. */
  }
  return result
}

/** The measure on the device of `needs` in flight, else one started on it after the end of the
 *  last one of its adapter `key`: it leaves `measuring` the moment its stop aborts, or once it
 *  settles, and `ends` once it ended with no measure of the adapter started after it. */
function measureOf(
  key: string,
  needs: MeasureNeeds,
  options: HardwareBenchmarkOptions | undefined,
) {
  const { drawing } = needs
  const running = measuring.get(drawing)
  if (running) return running
  const stop = new AbortController()
  const promise = measureOn(needs, options, stop.signal, ends.get(key))
  const own: Measure = { promise, askers: 0, stop }
  const forget = () => void (measuring.get(drawing) === own && measuring.delete(drawing))
  stop.signal.addEventListener('abort', forget, { once: true })
  const end = promise.then(
    (result) => (forget(), result),
    () => void forget(),
  )
  void end.then(() => void (ends.get(key) === end && ends.delete(key)))
  ends.set(key, end)
  measuring.set(drawing, own)
  return own
}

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
 * of the world under way with that refusal, at once — its measure stopped, its worker terminated
 * and nothing kept, unless another world of the page still waits on it. Its start starts nothing:
 * a run the module's stop ended is asked again by the page, never resumed. A world being disposed
 * (`disposed`) stops its modules: that stop leaves its runs to the world's own end, which refuses
 * them with its reason — no refusal of the module made in the disposal, kept by what it refused.
 */
export function benchmarkLife(state: () => ModuleState, disposed: () => boolean): BenchmarkRuns {
  let runs = new AbortController()
  return {
    signal(): AbortSignal {
      const { enabled, by } = state()
      if (!enabled) throw moduleOff(RUN_CALL, 'benchmark', by)
      return runs.signal
    },
    stop() {
      if (disposed()) return
      runs.abort(moduleOff(RUN_CALL, 'benchmark', state().by))
      runs = new AbortController()
    },
  }
}

/**
 * The page's benchmark for a world drawing on `device` (`undefined` while none is granted), stopped
 * by `signal` when the world is disposed and by its module's stop (`life`). `saved` reads the result
 * kept for the device's adapter, the module on or off; `run`, refused as it is asked while the
 * module is off, waits on the measure of its device (`measureOf`, one at a time on an adapter whichever world
 * asks) under the world's own stop, which refuses it at once wherever the measure stands; the
 * measure goes on while another world waits on it, and is stopped once none does. The run
 * `'auto'` makes (`known`) starts once the world's first image is shown (`shown`) and its page is
 * shown: the compiles that image waited for are done, while those asked after it and the
 * streaming's fills may still run beside it. It takes the result the world
 * knows by then, else the one kept for the adapter, and measures nothing.
 */
function pageBenchmark(
  device: () => Promise<GPUDevice | undefined>,
  signal: AbortSignal,
  life: BenchmarkRuns,
  shown: () => Promise<void>,
  store: () => ResultStore | null = pageStore,
  load = loadRun,
): QualityBenchmark {
  /** The result kept for the adapter of `drawing`, `null` without one. */
  const keptFor = (drawing: GPUDevice | undefined) => {
    if (!drawing || signal.aborted) return null
    // No result is read for an adapter the device does not state: it would be every unknown adapter's.
    const { adapter } = gpuCapsOf(drawing)
    if (adapter === undefined) return null
    try {
      return keptResult(JSON.parse(store()?.getItem(STORE) ?? 'null'), adapter)
    } catch {
      return null
    }
  }
  return {
    saved: async () => keptFor(await device()),
    run(options, known) {
      // A world disposed refuses with its own end, whatever its module then reads.
      signal.throwIfAborted()
      // Refused while the module is off, before the device is waited for; this world's wait
      // stopped by its stop or the world's disposal, whatever the measure waits for.
      const stopped = AbortSignal.any([signal, life.signal()])
      return (async () => {
        const drawing = await waited(device(), stopped)
        if (known) {
          await waited(shown(), stopped)
          // Nor on a page hidden meanwhile, whose throttled frames would skew what is kept.
          await pageShown(stopped)
          // Found while it waited, by a run the page asked: the machine, which now draws the
          // world, is not measured again, nor a worse index kept for the next visits.
          const kept = known() ?? keptFor(drawing)
          if (kept) return kept
        }
        // One measure at a time for an adapter, whichever world asks: a second world on the same
        // device waits on the first one's, the last to leave it stopping it; one on another device
        // measures on its own after it — or takes what that one found, where its run takes it and
        // the adapter is stated: a result is never another unknown adapter's.
        const key = (drawing && gpuCapsOf(drawing).adapter) || ''
        const needs = { drawing, store, load, found: !!known && key !== '' }
        const measure = measureOf(key, needs, options)
        return waitShared(measure, stopped, () => measure.stop.abort(ABANDONED))
      })()
    },
  }
}

/** The benchmark of a world drawing on the device `device` holds (`device.ts`), its runs held by
 *  its module's life `life` (`benchmarkLife`), the run `'auto'` makes started once its first image
 *  is `shown`: it reads that device's adapter once the grant asked last settles; `store` and `load`
 *  stand for the page's. */
export const worldBenchmark =
  (
    device: { readonly pending: Promise<unknown>; readonly gpuDevice: GPUDevice | undefined },
    life: BenchmarkRuns,
    shown: () => Promise<void>,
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
      shown,
      store,
      load,
    )
