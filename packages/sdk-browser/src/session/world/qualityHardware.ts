import type { QualityGroup } from '../../../../sdk-core/src/runtime/renderSettings.ts'
import type { QualityLevel } from '../../../../sdk-core/src/runtime/qualityLevels.ts'
import {
  resultLevels,
  type HardwareBenchmarkResult,
} from '../../../../sdk-core/src/modules/benchmark/engine.ts'
import type { HardwareBenchmarkOptions, QualityBenchmark } from '../../modules/benchmark/engine.ts'
import { pageShown } from './pageLeave.ts'

/** What the benchmark found on this machine (`world.quality.hardware`): the indices, each test's
 *  own index, the work, and what they give — each group's level, `null` without a graphics
 *  index. */
export type QualityHardware = HardwareBenchmarkResult & {
  /** Each group's quality level, `null` without a graphics index. */
  groups: Record<QualityGroup, QualityLevel> | null
}

/** No benchmark: nothing kept, and a run refused. */
export const NO_BENCHMARK: QualityBenchmark = {
  saved: () => Promise.resolve(null),
  run: () => Promise.reject(new Error('HARDWARE_BENCHMARK_UNAVAILABLE: this world runs none')),
}

/** The most the world's opening waits for the benchmark (a run is a few seconds of the device's work): past it the default level draws. */
const BENCHMARK_LIMIT_MS = 60_000

/** `resultLevels`, worked out once a result: the groups' levels are read at every frame
 *  (`ParticlePool.effects`), allocating nothing. */
function levelsOnce() {
  let worked: { of: HardwareBenchmarkResult; levels: ReturnType<typeof resultLevels> } | undefined
  return (result: HardwareBenchmarkResult) => {
    if (worked?.of !== result) worked = { of: result, levels: resultLevels(result) }
    return worked.levels
  }
}

/** What a reader is handed of the known `result` (`world.quality.hardware`, the instruments'
 *  report), `null` without one: a copy of its own, its arrays and levels too — the steps are the
 *  kept result's, the levels those the frames draw at (`levels`) —, so nothing a page writes in
 *  it reaches the engine. */
function hardwareView(
  result: HardwareBenchmarkResult | null,
  levels: () => ReturnType<typeof resultLevels> | null,
): QualityHardware | null {
  if (!result) return null
  const groups = levels()?.groups
  return {
    ...result,
    cpuSteps: [...result.cpuSteps],
    gpuSteps: [...result.gpuSteps],
    groups: groups ? { ...groups } : null,
  }
}

/** `attempt` waited for `BENCHMARK_LIMIT_MS` at most: settled then, whether it answered or not. */
const withinLimit = (attempt: Promise<void>) =>
  Promise.race([
    attempt,
    new Promise<void>((done) => {
      const timer = setTimeout(done, BENCHMARK_LIMIT_MS)
      void attempt.finally(() => clearTimeout(timer))
    }),
  ])

/**
 * The world quality's hold on the hardware benchmark `benchmark`: the result it knows, read from
 * what is kept once `auto` is asked (`look`) or found by a run the page asks, or by the one run
 * `look` starts where nothing is kept for the adapter; `found` is told each time it learns one.
 * The world's opening waits for that decision (`settled`): the quality is chosen before the first
 * image, as the reference runs its benchmark at the first launch, before it renders, and keeps the
 * result in its settings; it is never changed in the course of the frames.
 */
export function qualityHardware(benchmark: QualityBenchmark, found: () => void) {
  let result: HardwareBenchmarkResult | null = null,
    looked: Promise<void> | undefined,
    looking = false
  const levelsOf = levelsOnce()
  /** The levels the known result gives, `null` without one. */
  const levels = () => (result ? levelsOf(result) : null)
  /** What a reader is handed (`hardwareView`). */
  const view = () => hardwareView(result, levels)
  return {
    levels,
    /** Reads the result kept for the world's adapter; where none is kept, runs the benchmark,
     *  never in a frame, and keeps it for the adapter — or takes what the measure of the adapter
     *  it waited for, another world's on another device, just found; a run the benchmark module
     *  refuses, off, leaves no result known. One attempt at a time, none once a result is known:
     *  `'auto'` asked again while one runs waits for it. */
    look() {
      if (result || looking) return
      looking = true
      const attempt = benchmark
        .saved()
        .then(async (kept) => {
          if (result) return
          // A run is seconds of the GPU's work: never on a hidden page, whose throttled frames
          // would skew what is kept for the adapter.
          if (!kept) kept = await pageShown().then(() => benchmark.run(undefined, true))
          result = kept
          found()
        })
        .catch(() => {})
        .finally(() => void (looking = false))
      // A benchmark that never answers leaves the world at its default level after `BENCHMARK_LIMIT_MS`: the first session is not held for it longer.
      looked ??= withinLimit(attempt)
    },
    /** Settled once the decision is made: the kept result read or the run done, at once where `look` was never asked. */
    settled: () => looked ?? Promise.resolve(),
    /** The page's members: the result, and a run; `chosen` is told once a run's result is known. */
    accessors: (chosen: () => void) => ({
      /** What the hardware benchmark found on this machine, kept from an earlier visit on this
       *  adapter or found by the last run (`QualityHardware`); `null` before any. */
      get hardware(): QualityHardware | null {
        return view()
      },
      /** Runs the hardware benchmark, keeps its result for this adapter and draws it: the preset
       *  becomes `'auto'`. Answers what it found. Refused while the benchmark module is off, before
       *  its code is fetched, and ended by its stop, nothing kept (`MODULE_OFF`). */
      async benchmark(asked?: HardwareBenchmarkOptions): Promise<QualityHardware> {
        result = await benchmark.run(asked)
        chosen()
        return view()!
      },
    }),
  }
}
