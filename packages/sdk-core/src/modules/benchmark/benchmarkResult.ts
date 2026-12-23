// What a run of the hardware benchmark leaves (`hardwareBenchmark.ts`): the level each quality group
// takes from its indices, and the result as it is kept between visits. A world reads these at its
// start, without a run, whose tests and arithmetic the benchmark family holds.
import { QUALITY_PRESETS, type QualityLevel } from '../../runtime/qualityLevels.ts'
import type { QualityGroup } from '../../runtime/renderSettings.ts'

/** What a run found, as kept between visits: the indices (the processor one `null` where no worker
 *  ran its tests or its clock is too coarse to time them, the graphics one on a device with no GPU
 *  timestamps or with a test unmeasured), each test's own index, the work asked and the work the
 *  graphics tests ran at (`steppedWorkScale`, `hardwareBenchmark.ts`), and the graphics
 *  multiplier. */
export type HardwareBenchmarkResult = {
  /** The processor index; `null` where no worker ran its tests, or on a clock too coarse to time
   *  them (`CPU_CLOCK_STEP`, `hardwareBenchmark.ts`). */
  cpuIndex: number | null
  /** The graphics index; `null` without GPU timestamps or with a test unmeasured. */
  gpuIndex: number | null
  /** Each processor test's own index. */
  cpuSteps: number[]
  /** Each graphics test's own index. */
  gpuSteps: number[]
  /** The work asked of the tests, a whole number of at least 1. */
  workScale: number
  /** The work the graphics tests ran at, a whole number of at least 1. */
  gpuWorkScale: number
  /** The graphics multiplier, above 0. */
  gpuMultiplier: number
}

/** Which index a group reads: the graphics one, or the lower of the two. */
type PerfIndexKind = 'gpu' | 'min'
/** A group's row: the index it reads and the three thresholds from level 0 to 1, 1 to 2, 2 to 3. */
type PerfIndexRow = { kind: PerfIndexKind; thresholds: readonly [number, number, number] }

/** The index under which the groups that read the lower of the two draw at `smooth`, without
 *  shadows. */
const SMOOTH_INDEX = 18

const GPU_ROW: PerfIndexRow = { kind: 'gpu', thresholds: [18, 42, 115] }
const MIN_ROW: PerfIndexRow = { kind: 'min', thresholds: [SMOOTH_INDEX, 42, 105] }

/** Each quality group's row. The indirect light reads one row for its global illumination and its
 *  reflections both; the foliage reads its own (`GPU 18 42 115`). */
const PERF_INDEX_ROWS: Readonly<Record<QualityGroup, PerfIndexRow>> = {
  viewDistance: MIN_ROW,
  edgeSmoothing: GPU_ROW,
  shadows: MIN_ROW,
  indirectLight: GPU_ROW,
  imageEffects: GPU_ROW,
  textures: GPU_ROW,
  effects: MIN_ROW,
  foliage: GPU_ROW,
}

/** The level, 0 to 3, `row` gives the indices: the thresholds its index is not below. A row of kind
 *  `min` reads the lower of the two indices; without a processor index (`null`: no worker ran its
 *  tests, or its clock is too coarse) it reads the graphics one alone. */
function levelFromPerfIndex(row: PerfIndexRow, gpu: number, cpu: number | null) {
  const index = row.kind === 'min' && cpu !== null ? Math.min(cpu, gpu) : gpu
  let level = 0
  for (const threshold of row.thresholds) {
    if (index < threshold) break
    level++
  }
  return level
}

/** Each group's level the indices give: levels 0 to 3 are the
 *  presets `smooth` to `max`; the benchmark never gives `cinematic`. */
function benchmarkLevels(gpu: number, cpu: number | null) {
  const groups = Object.fromEntries(
    (Object.keys(PERF_INDEX_ROWS) as QualityGroup[]).map((group) => [
      group,
      QUALITY_PRESETS[levelFromPerfIndex(PERF_INDEX_ROWS[group], gpu, cpu)],
    ]),
  ) as Record<QualityGroup, QualityLevel>
  return { groups }
}

/** The levels a result gives, `null` without a graphics index: every group reads it. */
export const resultLevels = (result: HardwareBenchmarkResult) =>
  result.gpuIndex === null ? null : benchmarkLevels(result.gpuIndex, result.cpuIndex)

/** The version of the kept result: a change of the tests, their times or the thresholds raises it,
 *  and a result kept under another is measured again. */
const BENCHMARK_VERSION = 4

/** The adapter a result was measured on, as its key: another one is measured again. */
export const adapterKey = (info: {
  vendor: string
  architecture: string
  device: string
  description: string
}) => [info.vendor, info.architecture, info.device, info.description].join('|')

/** What is kept of a result: `toConfirm` names the visit that measured it, where a later one has to
 *  find it again before any other reads it (`nextRecord`). */
type KeptRecord = ReturnType<typeof keptRecord> & { toConfirm?: string }

/** The record in `value` for adapter `adapter`: `null` unless it was written at this version, on that
 *  adapter, with indices that are numbers above 0 (or none). */
function recordFor(value: unknown, adapter: string): KeptRecord | null {
  if (!value || typeof value !== 'object') return null
  const kept = value as { version?: unknown; adapter?: unknown; result?: unknown }
  if (kept.version !== BENCHMARK_VERSION || kept.adapter !== adapter) return null
  const r = (kept.result ?? {}) as Record<string, unknown>
  const index = (x: unknown) => x === null || (typeof x === 'number' && Number.isFinite(x) && x > 0)
  const numbers = (x: unknown) => Array.isArray(x) && x.every((n) => typeof n === 'number')
  const scale = (x: unknown) => Number.isInteger(x) && (x as number) >= 1
  if (!index(r.cpuIndex) || !index(r.gpuIndex) || !numbers(r.cpuSteps) || !numbers(r.gpuSteps))
    return null
  if (!scale(r.workScale) || !scale(r.gpuWorkScale) || !(Number(r.gpuMultiplier) > 0)) return null
  return value as KeptRecord
}

/** The result the visit `visit` reads in `value` for adapter `adapter` (`recordFor`): `null` for one
 *  another visit left to confirm, which is measured again. */
export function keptResult(value: unknown, adapter: string, visit?: string) {
  const kept = recordFor(value, adapter)
  return kept && (kept.toConfirm === undefined || kept.toConfirm === visit) ? kept.result : null
}

/** What is kept of `result`, measured on `adapter`. */
export const keptRecord = (result: HardwareBenchmarkResult, adapter: string) => ({
  version: BENCHMARK_VERSION,
  adapter,
  result,
})

/** Whether the processor index of `result` alone takes groups to `smooth`: with no graphics index, or
 *  one as low, it decides nothing. */
const processorDecides = ({ cpuIndex, gpuIndex }: HardwareBenchmarkResult) =>
  cpuIndex !== null && gpuIndex !== null && cpuIndex < SMOOTH_INDEX && gpuIndex >= SMOOTH_INDEX

/** What the visit `visit` keeps of `result`, measured on `adapter`, over what was kept (`before`): a
 *  processor index that alone takes the shadows away may be a busy machine's, so it is left to
 *  confirm until a second visit finds it so. */
export function nextRecord(
  result: HardwareBenchmarkResult,
  adapter: string,
  before: unknown,
  visit: string,
): KeptRecord {
  const kept = recordFor(before, adapter)
  const again = !!kept && kept.toConfirm !== visit && processorDecides(kept.result)
  const record = keptRecord(result, adapter)
  return processorDecides(result) && !again ? { ...record, toConfirm: visit } : record
}
