import {
  BENCHMARK_MILLISECONDS,
  BENCHMARK_WORK_SCALE,
  CPU_METHODS,
  CPU_MILLISECONDS,
  GPU_METHODS,
  GPU_WARMUP_WORK_SCALE,
  boundedWorkScale,
  checkBenchmarkOptions,
  CPU_CLOCK_STEP,
  fastestRun,
  iterationWorkScale,
  steppedWorkScale,
  timerStep,
  weightedPerfIndex,
  type BenchmarkMeasure,
} from '../../../../sdk-core/src/modules/benchmark/hardwareBenchmark.ts'
import type { CpuRun } from './benchmarkWorker.ts'
import type { HardwareBenchmarkResult } from '../../../../sdk-core/src/modules/benchmark/benchmarkResult.ts'
import { waited } from '../../../../sdk-core/src/runtime/sharedRead.ts'
import { probeWorldDevice } from '../../api/capability/worldReady.ts'
import { gpuCapsOf } from '../../gpu/core/gpuCaps.ts'
import { createGpuBenchmark } from './gpu/gpuBenchmark.ts'
import { besideModule, startModuleWorker } from '../../session/host/besideModule.ts'
import type { HardwareBenchmarkOptions } from './benchmarkSource.ts'

/** The graphics tests on a device (`createGpuBenchmark`). */
type GraphicsTests = Awaited<ReturnType<typeof createGpuBenchmark>>

/** What a run starts: the processor tests' worker and the graphics tests' own device; the clock its
 *  time is bounded by, in milliseconds, and the graphics tests it makes on a device — the page's
 *  where not given. */
type BenchmarkNeeds = {
  worker(): Worker
  device(): Promise<GPUDevice>
  clock?: () => number
  graphics?: (device: GPUDevice) => Promise<GraphicsTests>
}

/** The page's: the worker module beside this one, and a device asked the way a world asks its own. */
const PAGE_NEEDS: BenchmarkNeeds = {
  worker: () => startModuleWorker(besideModule('benchmarkWorker', import.meta.url)),
  device: probeWorldDevice,
}

/** The page's clock, in milliseconds. */
const pageClock = () => performance.now()

const f = Math.fround

/** One run of processor test `method` in `worker`: its pieces' seconds and its clock's step; refused if the
 *  worker fails or the run is stopped, its wait on the stop let go once it answers (`waited`). */
function processorRun(worker: Worker, method: number, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const answer = new Promise<CpuRun>((resolve, reject) => {
    const failed = (event: Event) => {
      event.preventDefault()
      reject(new Error('HARDWARE_BENCHMARK_WORKER: the processor tests did not run'))
    }
    worker.onmessage = (event) => resolve(event.data as CpuRun)
    worker.onerror = failed
    worker.onmessageerror = failed
    worker.postMessage(method)
  })
  return waited(answer, signal)
}

/** The processor index at `workScale`: each test run `workScale` times in the worker, in order, or
 *  as many times as its share of `CPU_MILLISECONDS` from `started` on `clock` holds, once at least,
 *  its time that of a run at its fastest piece's speed (`fastestRun`); `null` where the worker does
 *  not run or its clock is too coarse (`CPU_CLOCK_STEP`), which no level reads. */
async function measureProcessor(
  workScale: number,
  start: () => Worker,
  clock: () => number,
  started: number,
  signal?: AbortSignal,
) {
  let worker: Worker
  try {
    worker = start()
  } catch {
    return null
  }
  try {
    const measures: BenchmarkMeasure[] = []
    for (let method = 0; method < CPU_METHODS.length; method++) {
      const ends = started + (CPU_MILLISECONDS * (method + 1)) / CPU_METHODS.length
      const { pieces, step } = await processorRun(worker, method, signal)
      if (step > CPU_CLOCK_STEP) return null
      const runs = [pieces]
      while (runs.length < workScale && clock() < ends)
        runs.push((await processorRun(worker, method, signal)).pieces)
      measures.push(fastestRun(runs, step))
    }
    return weightedPerfIndex(CPU_METHODS, measures)
  } catch (error) {
    if (signal?.aborted) throw error
    return null
  } finally {
    worker.terminate()
  }
}

/** Whether iteration `iteration` of a graphics run is asked, by `deadline` on `clock`: the first
 *  always; each next one where the one before it, grown by the work it adds, would still end by
 *  then. A stop refuses it. */
function iterationsUntil(clock: () => number, deadline: number, signal?: AbortSignal) {
  let asked = clock()
  return (iteration: number) => {
    signal?.throwIfAborted()
    const now = clock(),
      last = now - asked
    asked = now
    if (iteration === 0) return true
    const grows = iterationWorkScale(iteration, 1) / iterationWorkScale(iteration - 1, 1)
    return now + last * grows <= deadline
  }
}

/**
 * The graphics index on `device`, its tests ended by `deadline` on `clock`: a probe at 15 % of
 * `workScale`, in a third of the time left at most, reads the step of the device's clock
 * (`timerStep`) and the time a unit of work takes; the measure then runs at the work scaled by that
 * step (`steppedWorkScale`), held to what runs its first iterations in the time left
 * (`boundedWorkScale`), until the deadline. `null` on a device with no GPU timestamps, which times
 * nothing.
 */
async function measureGraphics(
  workScale: number,
  device: GPUDevice,
  tests: (device: GPUDevice) => Promise<GraphicsTests>,
  clock: () => number,
  deadline: number,
  signal?: AbortSignal,
) {
  if (!gpuCapsOf(device).timestamp) return null
  const benchmark = await tests(device)
  try {
    const probeScale = f(workScale * f(GPU_WARMUP_WORK_SCALE))
    const probeEnds = clock() + (deadline - clock()) / 3
    const probe = await benchmark.run(probeScale, true, iterationsUntil(clock, probeEnds, signal))
    signal?.throwIfAborted()
    const stepped = steppedWorkScale(workScale, timerStep(probe.stamps))
    const seconds = (deadline - clock()) / 1000
    const scale = boundedWorkScale(stepped, probe.measures, probeScale, probe.iterations, seconds)
    const { measures } = await benchmark.run(scale, false, iterationsUntil(clock, deadline, signal))
    return { ...weightedPerfIndex(GPU_METHODS, measures), scale }
  } finally {
    benchmark.destroy()
  }
}

/**
 * Runs the hardware benchmark — the processor tests in a worker, then the graphics tests on the device
 * of the world that asks (`shared`, the one its session draws with, the benchmark running on the same
 * device as the frames, never destroying it), else on a device of their own, given back after — and
 * answers its result with the adapter it measured, within `BENCHMARK_MILLISECONDS` of its start.
 * `signal` stops it: the worker and the device it made are given back and the run is refused.
 */
export async function runHardwareBenchmark(
  options: HardwareBenchmarkOptions = {},
  signal?: AbortSignal,
  needs: BenchmarkNeeds = PAGE_NEEDS,
  shared?: GPUDevice,
): Promise<{ result: HardwareBenchmarkResult; adapter: string | undefined }> {
  const { workScale = BENCHMARK_WORK_SCALE, cpuMultiplier = 1, gpuMultiplier = 1 } = options
  checkBenchmarkOptions(workScale, cpuMultiplier, gpuMultiplier)
  const { clock = pageClock, graphics = createGpuBenchmark } = needs
  const started = clock()
  const processor = await measureProcessor(workScale, needs.worker, clock, started, signal)
  signal?.throwIfAborted()
  const device = shared ?? (await needs.device())
  try {
    signal?.throwIfAborted()
    const deadline = started + BENCHMARK_MILLISECONDS
    const measured = await measureGraphics(workScale, device, graphics, clock, deadline, signal)
    const result: HardwareBenchmarkResult = {
      cpuIndex: processor ? processor.index * cpuMultiplier : null,
      // An index at or below 0 — a test unmeasured — is no measure: no level is read from it.
      gpuIndex: measured && measured.index > 0 ? measured.index * gpuMultiplier : null,
      cpuSteps: processor?.steps ?? [],
      gpuSteps: measured?.steps ?? [],
      workScale,
      gpuWorkScale: measured?.scale ?? workScale,
      gpuMultiplier,
    }
    return { result, adapter: gpuCapsOf(device).adapter }
  } finally {
    if (!shared) device.destroy()
  }
}
