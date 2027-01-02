import { join } from 'node:path'
import { readJson, REPOSITORY_ROOT } from '../git/repository-files.ts'
import type { Took } from './green/inputs.ts'

// The test files above the time budget, listed in `slow-tests.json`: `check:changed` leaves them to
// the CI, which runs the whole suite before a merge, and names those it leaves; `--slow` runs them.
// The list only shrinks (`check-slow-tests.ts`): a new test above the budget is made cheaper, and
// one that comes under it leaves the list.

/** The slow test files, sorted. */
export const SLOW_TESTS_LIST = 'scripts/check/slow-tests.json'

/** What a test file may take, in milliseconds. */
const TEST_BUDGET_MS = 5_000

/** How far above the budget a file not listed must be to be refused. A loaded machine never adds to
 *  the time a test waits for a processor here, which is not counted; but a slow core, shared caches
 *  and low priority make the same work cost up to about three times its processor time. */
const LOAD_FACTOR = 3

export const readSlowTests = (root = REPOSITORY_ROOT) =>
  readJson(join(root, SLOW_TESTS_LIST)) as string[]

/** `selected` split between the tests to `run` and the slow ones `left` to the CI. A slow test the
 *  branch changed runs all the same. */
export function leaveSlow(
  selected: readonly string[],
  changed: ReadonlySet<string>,
  slow: readonly string[] = readSlowTests(),
): { run: string[]; left: string[] } {
  const listed = new Set(slow)
  const isLeft = (file: string) => listed.has(file) && !changed.has(file)
  return { run: selected.filter((file) => !isLeft(file)), left: selected.filter(isLeft) }
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`

/** What the last `times` of `files` tell against the list, by file. Each side reads the time a
 *  loaded machine cannot turn against it. A file is refused on the processor time of its process
 *  alone, far above the budget. A listed file leaves the list on the time from its start to its end,
 *  which load only makes longer: under the budget there, it is under it anywhere. A fault stands on
 *  every launch, the file green since or not; its file is run again on each (`leaveGreen`), so that
 *  one bad measure does not stand for ever. */
export function budgetFaults(
  files: readonly string[],
  times: ReadonlyMap<string, Took>,
  slow: readonly string[] = readSlowTests(),
): Map<string, string> {
  const listed = new Set(slow)
  const faults = new Map<string, string>()
  for (const file of files) {
    const took = times.get(file)
    if (!took) continue
    if (listed.has(file)) {
      if (took.wallMs <= TEST_BUDGET_MS)
        faults.set(
          file,
          `${file} takes ${seconds(took.wallMs)}, under the budget: take it off ${SLOW_TESTS_LIST}.`,
        )
    } else if (took.cpuMs > TEST_BUDGET_MS * LOAD_FACTOR)
      faults.set(
        file,
        `${file} takes ${seconds(took.cpuMs)} of processor, for a budget of ` +
          `${seconds(TEST_BUDGET_MS)}: make it cheaper with the same cases, or split it.`,
      )
  }
  return faults
}

/** What is wrong with the list `slow` itself, a line a fault: a name that is no test file any more,
 *  names out of order, a name `base`, the list the branch started from, did not hold. A listed file
 *  that moved keeps its place under its new name, the old one read in `movedFrom`. */
export function listFaults(
  slow: readonly string[],
  base: readonly string[] | null,
  isTest: (file: string) => boolean,
  movedFrom: ReadonlyMap<string, string> = new Map(),
): string[] {
  const faults = slow
    .filter((file) => !isTest(file))
    .map((file) => `${file} is no test file any more: take it off.`)
  if (slow.some((file, at) => at > 0 && slow[at - 1]! >= file))
    faults.push('The names are not in order, each once.')
  if (!base) return faults
  const fresh = slow.filter(
    (file) => !base.includes(file) && !base.includes(movedFrom.get(file) ?? ''),
  )
  if (fresh.length)
    faults.push(
      `${fresh.join(', ')}: the list only shrinks. Make a new slow test cheaper instead of listing it.`,
    )
  return faults
}
