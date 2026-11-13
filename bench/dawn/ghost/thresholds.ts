// The thresholds of the ghost measure (#1598): one file a page and path, a limit a number, set
// from a first run with a margin; a run above a limit fails and names it, a number no longer
// measured fails too, and the tool only ever lowers a limit: a better run tightens it, a worse
// one never loosens it.
import { readFileSync, writeFileSync } from 'node:fs'
import type { FlickerShares } from './flicker.ts'
import type { PathError } from './judge.ts'
import type { WindowErrors } from './windows.ts'

/** What one run of a path on a page gave, every number by its name (`ghostNumbers`). */
export interface GhostReport {
  page: string
  path: string
  numbers: Record<string, number>
}

/**
 * A run's numbers by name: `frame.<mean|p95|inMask|settled>.<mean|p95|worst>` (the spread over the
 * path's frames of each per-frame number), `window.<mean|worst>.<0…7>` (the error inside the
 * disocclusion mask, offset by offset) and `still.<over3|over10|over25>` (the still view's
 * flicker). A part not given, or a number that is `null` (no window at that offset), is left out.
 */
export function ghostNumbers(parts: {
  path?: PathError
  windows?: WindowErrors
  still?: FlickerShares
}) {
  const numbers: Record<string, number> = {}
  const put = (name: string, value: number | null) => {
    if (value !== null) numbers[name] = value
  }
  const { path, windows, still } = parts
  if (path)
    for (const key of ['mean', 'p95', 'inMask', 'settled'] as const)
      for (const [stat, value] of Object.entries(path[key] ?? {}))
        put(`frame.${key}.${stat}`, value)
  if (windows)
    for (const key of ['mean', 'worst'] as const)
      windows[key].forEach((value, at) => put(`window.${key}.${at}`, value))
  if (still)
    for (const key of ['over3', 'over10', 'over25'] as const) put(`still.${key}`, still[key])
  return numbers
}

/** The format word of a thresholds file. */
export const THRESHOLDS_FORMAT = 'trillion3d-ghost-thresholds/1'

/** The file of one page and path: a limit by number name; a number above its limit fails. */
export interface Thresholds {
  format: typeof THRESHOLDS_FORMAT
  page: string
  path: string
  limits: Record<string, number>
}

/**
 * A limit is the baseline's number times 1 + `relative`, plus `absolute`. The 5 % is above the 3 %
 * the bench takes for plays agreeing (`STABLE_SPREAD`, report/summary.ts), so a run as good as its
 * baseline does not fail on the spread between plays, and well under a tenth, so a tenth more error
 * fails. The 0.002 is the spread between plays of one camera's mean error past which the truth's
 * judge calls the camera frozen or replaced (truth/judge.ts, `ShotTruth.spread`): a number near 0
 * (a still view that does not flicker) is not failed by what two plays already differ by.
 */
export const BASELINE_MARGIN = { relative: 0.05, absolute: 0.002 }

const limitOf = (value: number, margin: typeof BASELINE_MARGIN) =>
  value * (1 + margin.relative) + margin.absolute

/** Refuses thresholds of another page or path than the run's. */
function sameSubject(report: GhostReport, thresholds: Thresholds) {
  if (report.page !== thresholds.page || report.path !== thresholds.path)
    throw new Error(
      `BENCH_GHOST_SUBJECT: the thresholds of ${thresholds.page} ${thresholds.path} held to a run of ${report.page} ${report.path}`,
    )
}

/** The thresholds a first run sets: each of its numbers' limit (`BASELINE_MARGIN`). */
export function baselineThresholds(report: GhostReport, margin = BASELINE_MARGIN): Thresholds {
  const limit = ([name, value]: [string, number]) => [name, limitOf(value, margin)]
  return {
    format: THRESHOLDS_FORMAT,
    page: report.page,
    path: report.path,
    limits: Object.fromEntries(Object.entries(report.numbers).map(limit)),
  }
}

/** What fails of `report` against `thresholds`, each failure naming its number, value and limit;
 *  none when it holds. A number the thresholds hold that the run did not measure fails. */
export function checkThresholds(report: GhostReport, thresholds: Thresholds) {
  sameSubject(report, thresholds)
  const failures: string[] = []
  for (const [name, limit] of Object.entries(thresholds.limits)) {
    const value = report.numbers[name]
    if (!Number.isFinite(value)) failures.push(`${name}: not measured, its threshold ${limit}`)
    else if (value > limit) failures.push(`${name} = ${value}, above its threshold ${limit}`)
  }
  return failures
}

/** `thresholds` with each limit lowered to the one `report` would set, where that is lower: a
 *  limit never rises, and a number the thresholds do not hold is not added. */
export function tightenThresholds(
  thresholds: Thresholds,
  report: GhostReport,
  margin = BASELINE_MARGIN,
): Thresholds {
  sameSubject(report, thresholds)
  const limits = Object.entries(thresholds.limits).map(([name, limit]) => {
    const value = report.numbers[name]
    return [name, Number.isFinite(value) ? Math.min(limit, limitOf(value, margin)) : limit]
  })
  return { ...thresholds, limits: Object.fromEntries(limits) }
}

/** The thresholds a file holds, refused by name when it is not a thresholds file. */
export function readThresholds(file: string): Thresholds {
  const read = JSON.parse(readFileSync(file, 'utf8'))
  const limits: unknown = read?.limits
  const shaped =
    read?.format === THRESHOLDS_FORMAT &&
    typeof read.page === 'string' &&
    typeof read.path === 'string' &&
    typeof limits === 'object' &&
    limits !== null &&
    Object.values(limits).every((limit) => Number.isFinite(limit))
  if (!shaped) throw new Error(`BENCH_GHOST_THRESHOLDS: ${file} is not a thresholds file`)
  return read
}

/** Writes `thresholds` to `file`, two spaces a level and a last newline. */
export function writeThresholds(file: string, thresholds: Thresholds) {
  writeFileSync(file, `${JSON.stringify(thresholds, null, 2)}\n`)
}
