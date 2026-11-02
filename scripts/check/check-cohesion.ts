// `pnpm run check:cohesion`: how long a function may be and how many paths it may take, in place of
// a bound on the file.
//
// `check:lines` held — nothing in the source exceeded 200 lines — while it stopped describing the
// code: 42 modules sat at exactly the bound and 14 commits in a week existed only to get back under
// it, one of them splitting a single import in two to save three lines. A line count on a file
// cannot see the two things that make a function hard to change, so it is measured here instead.
//
//   --changed   the two bounds read only the functions a branch changes (a line of theirs added or
//               edited against its base, `changedLines`), so new and edited code meets them while
//               the functions that predate them are not a mass refactor, and a file moved or an
//               import rewritten holds nobody to them.
//
// A bound is a ratchet. It is set at what the tree measures, it never rises to let a change through,
// and it falls as the tree is brought under it. A function that cannot be split is argued, by hand, in
// `check-cohesion-baseline.json` (`check-cohesion-baseline.ts`). What the gate does not measure is the
// number of declarations a module holds: the tree decomposes by responsibility at a fine grain on
// purpose, and a gate on that would condemn the style rather than a defect.
import { functionsOf } from './check-cohesion-measure.ts'
import {
  BASELINE,
  judgeExceptions,
  readExceptions,
  type Bound,
  type ExceptionReport,
  type OverFunction,
} from './check-cohesion-baseline.ts'
import {
  changedLines,
  isTestModule,
  REPOSITORY_ROOT,
  sourceFilesOf,
  unitOf,
  type LineRange,
} from '../git/repository-files.ts'

/** A function a branch changes stays inside this many lines. The tree's own longest was 189
 *  (`createStreamingQueue`) when the bound was set. */
export const MAX_FUNCTION_LINES = 60

/** And inside this complexity, on the same terms: past this many paths a unit test of it stops
 *  being readable.
 *
 *  This is McCabe with a deviation, and the deviation is deliberate: `&&`, `||` and `??` each add a
 *  path, which stock McCabe does not count. Much of what this bound reports is a guard chain rather
 *  than a decision tree, which is why the number is not comparable to ESLint's `complexity` rule and
 *  why the gate says which measure it used. The tree's own worst measured 65 when it was set. */
export const MAX_COMPLEXITY = 20

const EXTS = /\.m?ts$/

/** The bounds of the gate. */
const BOUND: Bound = { lines: MAX_FUNCTION_LINES, complexity: MAX_COMPLEXITY }

/** Whether a function of `file` spanning `first` to `last` was changed; every one by default. */
type Touched = (file: string, first: number, last: number) => boolean

/** Every function of `files` over the bounds, worst first, keyed as an exception names it:
 *  `<file>::<name>`, or `<file>::<name>~<n>` for the n-th of a name the file gives several functions,
 *  which no exception may name. */
export function overBound(
  files: Map<string, string>,
  touched: Touched = () => true,
): OverFunction[] {
  const over: OverFunction[] = []
  for (const [file, text] of files) {
    if (!unitOf(file) || isTestModule(file)) continue
    const fns = functionsOf(file, text)
    const named = new Map<string, number>()
    for (const { name } of fns) named.set(name, (named.get(name) ?? 0) + 1)
    const seen = new Map<string, number>()
    for (const fn of fns) {
      const nth = (seen.get(fn.name) ?? 0) + 1
      seen.set(fn.name, nth)
      if (fn.lines <= BOUND.lines && fn.complexity <= BOUND.complexity) continue
      const key = `${file}::${fn.name}${named.get(fn.name)! > 1 ? `~${nth}` : ''}`
      over.push({ ...fn, file, key, touched: touched(file, fn.line, fn.line + fn.lines - 1) })
    }
  }
  return over.sort((a, b) => b.complexity - a.complexity || b.lines - a.lines)
}

/** A function as the gate prints it: `file:line name`, its lines and its complexity. */
export const describeOver = (fn: OverFunction) =>
  `${fn.file}:${fn.line} ${fn.name} is ${fn.lines} lines with a complexity of ${fn.complexity}`

/** What the gate has to say, one line a finding. */
export function findingsOf(report: ExceptionReport): string[] {
  return [
    ...report.fresh.map((fn) => `${describeOver(fn)}, over the bound, and no exception names it`),
    ...report.grown.map(
      ({ fn, entry }) =>
        `${describeOver(fn)}: past its exception of ${entry.lines} lines and ${entry.complexity}`,
    ),
    ...report.stale.map(
      (entry) =>
        `${entry.function} is under its exception of ${entry.lines} lines and ${entry.complexity}, ` +
        `or gone: lower or remove the entry`,
    ),
    ...report.refused.map(
      ({ entry, why }) => `${entry.function} is refused as an exception: ${why}`,
    ),
  ]
}

/** Whether `file`'s lines `first` to `last` meet a line `changed` names. */
const meets =
  (changed: Map<string, LineRange[] | 'all'>): Touched =>
  (file, first, last) => {
    const ranges = changed.get(file)
    return ranges === 'all' || !!ranges?.some(([from, to]) => from <= last && to >= first)
  }

if (import.meta.main) {
  const changed = process.argv.includes('--changed') ? changedLines() : null
  const read = (file: string) => !changed || changed.has(file)
  const files = sourceFilesOf(
    EXTS,
    REPOSITORY_ROOT,
    (file) => !!unitOf(file) && !isTestModule(file) && read(file),
  )
  const exceptions = readExceptions(REPOSITORY_ROOT)
  const over = overBound(files, changed ? meets(changed) : undefined)
  const findings = findingsOf(judgeExceptions(over, exceptions, BOUND, read))
  for (const line of findings) console.error(line)
  if (findings.length) {
    console.error(
      `${findings.length} finding(s) on the bound of ${MAX_FUNCTION_LINES} lines and a complexity of ` +
        `${MAX_COMPLEXITY}, each &&, || and ?? counted as a path (ESLint's \`complexity\` does not: the ` +
        `two numbers are not comparable). Split the function, or argue it in \`${BASELINE}\`.`,
    )
    process.exitCode = 1
  } else
    console.log(
      `No ${changed ? 'changed ' : ''}function is over ${MAX_FUNCTION_LINES} lines or a complexity of ` +
        `${MAX_COMPLEXITY} beyond the ${exceptions.length} exception(s) \`${BASELINE}\` names.`,
    )
}
