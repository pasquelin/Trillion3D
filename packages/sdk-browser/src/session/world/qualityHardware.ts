import type { QualityGroup } from '../../../../sdk-core/src/runtime/renderSettings.ts'
import type { QualityLevel } from '../../../../sdk-core/src/runtime/qualityLevels.ts'
import {
  resultLevels,
  type HardwareBenchmarkResult,
} from '../../../../sdk-core/src/modules/benchmark/engine.ts'
import type { HardwareBenchmarkOptions, QualityBenchmark } from '../../modules/benchmark/engine.ts'

/** What the benchmark found on this machine (`world.quality.hardware`): the indices, each test's
 *  own index, the work, and what they give — each group's level, `null` without a graphics
 *  index. */
export type QualityHardware = HardwareBenchmarkResult & {
  /** Each group's quality level, `null` without a graphics index. */
  groups: Record<QualityGroup, QualityLevel> | null
}

/** No benchmark: nothing kept, and a run refused as it is asked. */
export const NO_BENCHMARK: QualityBenchmark = {
  saved: () => Promise.resolve(null),
  run: () => {
    throw new Error('HARDWARE_BENCHMARK_UNAVAILABLE: this world runs none')
  },
}

/** The level every group is drawn at under `'auto'` while the run measures this machine, nothing
 *  kept for its adapter: the medium, safe for any machine — the world never waits for
 *  the measure, whose answer is swapped in once it lands. */
const MEASURING_LEVEL: QualityLevel = 'balanced'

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

/** What the world quality holds of the hardware benchmark (`qualityHardware`): the result it
 *  knows, whether an attempt is under way (`looking`), and whether a run measured (`measured`);
 *  `levels` gives the known result's levels. */
type HardwareHold = {
  readonly benchmark: QualityBenchmark
  /** Told each time the levels the hold gives change. */
  readonly found: () => void
  readonly levels: () => ReturnType<typeof resultLevels> | null
  result: HardwareBenchmarkResult | null
  looking: boolean
  measured: boolean
}

/** The run `'auto'` makes where nothing is kept, asked now so a refusal is known before the first
 *  image, measuring once that image is shown (`worldBenchmark`): never on a hidden page, whose
 *  throttled frames would skew what is kept for the adapter — the run itself waits for the page
 *  shown (`pageBenchmark`), never its ask: the levels are decided at once, and a world opening on a
 *  hidden page does its CPU work (its meshes cut, its reads) before it is shown. One refused as it
 *  is asked (the module off) leaves the levels as they stand. `MEASURING_LEVEL` is drawn from its
 *  ask until a result is known — a run stopped or failed leaves it —, the result's levels once it
 *  lands; one landing after the run the page asked changes nothing: the page's holds. Answers
 *  whether a run measures. */
function measure(hold: HardwareHold) {
  if (hold.result) return false
  const run = hold.benchmark.run(undefined, () => hold.result)
  hold.measured = true
  hold.found()
  void run
    .then(
      (kept) => {
        if (hold.result) return
        hold.result = kept
        hold.found()
      },
      () => {},
    )
    .finally(() => void (hold.looking = false))
  return true
}

/** Reads the result kept for the world's adapter, else — none, or one an earlier visit left to
 *  confirm (`nextRecord`) — starts the run (`measure`). */
async function lookOnce(hold: HardwareHold) {
  let measuring = false
  try {
    const kept = await hold.benchmark.saved()
    if (hold.result) return
    if (kept) {
      hold.result = kept
      return hold.found()
    }
    measuring = measure(hold)
  } catch {
    /* Nothing kept nor measured: the levels stand. */
  } finally {
    if (!measuring) hold.looking = false
  }
}

/** The page's members of the hold: the result, and a run; `chosen` is told once a run's result is
 *  known. */
function hardwareAccessors(hold: HardwareHold, chosen: () => void) {
  const view = () => hardwareView(hold.result, hold.levels)
  return {
    /** What the hardware benchmark found on this machine, kept from an earlier visit on this
     *  adapter or found by the last run (`QualityHardware`); `null` before any. */
    get hardware(): QualityHardware | null {
      return view()
    },
    /** Runs the hardware benchmark, keeps its result for this adapter — read by the next visits, or
     *  once a second one confirmed it where the processor index alone takes the shadows away — and
     *  draws it: the preset becomes `'auto'`. Answers what it found. Refused while the benchmark module is off, before
     *  its code is fetched, and ended by its stop, nothing kept (`MODULE_OFF`). */
    async benchmark(asked?: HardwareBenchmarkOptions): Promise<QualityHardware> {
      hold.result = await hold.benchmark.run(asked)
      chosen()
      return view()!
    },
  }
}

/**
 * The world quality's hold on the hardware benchmark `benchmark`: the result it knows, read from
 * what is kept once `auto` is asked (`look`) or found by a run the page asks, or by the one run
 * `look` starts where nothing is kept for the adapter; `found` is told each time the levels it
 * gives change. The world's opening waits for the read of what is kept (`settled`), never for a
 * run: the first image is drawn at the kept result's levels, else at `MEASURING_LEVEL`, the run
 * measuring once that image is shown (`worldBenchmark`) — beside the compiles asked after it and
 * the streaming's fills, which may still run —; its answer then drawn as any quality change is,
 * the image never held for it.
 */
export function qualityHardware(benchmark: QualityBenchmark, found: () => void) {
  const levelsOf = levelsOnce()
  const hold: HardwareHold = {
    benchmark,
    found,
    levels: () => (hold.result ? levelsOf(hold.result) : null),
    result: null,
    looking: false,
    measured: false,
  }
  /** The first read of what is kept. */
  let read: Promise<void> | undefined
  return {
    /** The level `group` is drawn at under `'auto'`: the known result's — `max` where it has no
     *  graphics index —; with none, `MEASURING_LEVEL` once a run measured, else `max`. */
    level: (group: QualityGroup): QualityLevel =>
      hold.result
        ? (hold.levels()?.groups[group] ?? 'max')
        : hold.measured
          ? MEASURING_LEVEL
          : 'max',
    /** The indices of the known result, which its levels are read from; none without one. */
    indices: () => ({ cpuIndex: hold.result?.cpuIndex, gpuIndex: hold.result?.gpuIndex }),
    /** Reads the result kept for the world's adapter; where none is kept, starts the run — which
     *  measures once the first image is shown —, and keeps its answer for the adapter — or takes
     *  what the measure of the adapter it waited for, another world's on another device, just
     *  found; a run the benchmark module refuses, off, leaves no result known. One attempt at a
     *  time, none once a result is known. */
    look() {
      if (hold.result || hold.looking) return
      hold.looking = true
      const attempt = lookOnce(hold)
      read ??= attempt
    },
    /** Settled once the levels of the first image are known: the kept result read, else the run
     *  started (or refused) and its level written — never waiting for its answer; at once where
     *  `look` was never asked. */
    settled: () => read ?? Promise.resolve(),
    /** The page's members (`hardwareAccessors`). */
    accessors: (chosen: () => void) => hardwareAccessors(hold, chosen),
  }
}
