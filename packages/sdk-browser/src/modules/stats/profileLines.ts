import { spread } from '../../../../math/src/scalar/quantile.ts'
import type { StatsProfileLine } from '../../../../sdk-core/src/modules/stats/report.ts'
import type { CpuStepSummary } from '../../diagnostic/time/stage/profiler.ts'
import { CPU_STEP_NAMES, CPU_STEP_STAGES } from '../../diagnostic/time/stage/cpuStepTable.ts'
import type { ProfileTaken } from './profile.ts'

// The `?profile` rows of the stats report, made of the profile's last second (`profile.ts`): the
// report's code, loaded with the panel, apart from the clock that runs from the module's start.

/** Engine steps that add up others: those with no stage in the engine's step table, shown as the
 *  total, never ranked beside their parts. */
const SUMS = new Set(CPU_STEP_NAMES.filter((_, index) => CPU_STEP_STAGES[index] === null))

/** The steps the profile ranks by their 95th percentile. */
const COSTLIEST = 5

/**
 * The profile rows of one second: the frames' clock (animation-frame callbacks), the page's hooks,
 * the engine's CPU total, its five costliest steps by 95th percentile (sums left out) and the
 * physics worker's step, each as median and 95th percentile; none for what was not measured. The
 * clock's rows come from `taken` alone; `summary`, the engine's CPU step window last read, adds the
 * engine's rows and is null while it is not read.
 */
export function profileLines(
  taken: ProfileTaken,
  summary: CpuStepSummary | null,
): StatsProfileLine[] {
  const lines: StatsProfileLine[] = []
  const add = (key: string, figures: { p50: number; p95: number } | null, raw?: boolean) => {
    if (figures && Number.isFinite(figures.p95)) lines.push({ key, raw, ...figures })
  }
  add('profile.cpuFrame', spread(taken.frameMs))
  add('profile.pageHooks', spread(taken.hooksMs))
  if (summary) {
    add('profile.engineCpu', summary.steps.totalMs ?? null)
    Object.entries(summary.steps)
      .flatMap(([name, stat]) => (stat && !SUMS.has(name) ? [[name, stat] as const] : []))
      .sort((a, b) => b[1].p95 - a[1].p95)
      .slice(0, COSTLIEST)
      .forEach(([name, figures]) => add(name.replace(/Ms$/, ''), figures, true))
  }
  add('profile.workerStep', spread(taken.stepMs))
  return lines
}
