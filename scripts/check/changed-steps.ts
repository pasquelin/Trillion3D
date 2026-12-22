import { GOLDEN } from '../native/golden-checks.ts'
import { TREE_GATES } from './validate-steps.ts'
import { appendAll } from '../../packages/math/src/sequence/lists.ts'
import { heldReads } from './held-sources.ts'
import { SLOW_TESTS_LIST } from './slow-tests.ts'
import { isUnitTest } from './unit-tests.ts'

// What `check:changed` runs for a change (`scripts/check/check-changed.ts`). A change that touches only
// documentation — Markdown, and images outside the code trees — runs the gates, and no scene cache,
// type check or unit test.

export const sourcePattern = /\.[cm]?ts$/
export const formatPattern = /\.(?:[cm]?ts|json)$/

const markdown = /\.md$/
const MESSAGE_CATALOGUE = 'packages/sdk-node/src/messages/messages.json'
// The notices ship in the package (`package.json` `files`): code, not documentation.
const packaged = /^THIRD_PARTY_NOTICES\.md$/
// Images outside the code trees, whose tests, fixtures and scene sources read them.
const documentImage =
  /^(?!tests\/|bench\/|packages\/|scripts\/).*\.(?:png|jpe?g|gif|webp|avif|svg)$/i

/** Whether `file` is documentation: Markdown, or an image outside the code trees. */
function isDocumentation(file: string): boolean {
  if (packaged.test(file)) return false
  return markdown.test(file) || documentImage.test(file)
}

/** Whether `paths` touch anything but documentation: an empty list counts as code, so a change
 *  that could not be listed never skips a gate. */
export function isCodeChange(paths: readonly string[]): boolean {
  return !paths.length || !paths.every(isDocumentation)
}

/** The script of the gate `step`: `check:x` is `node scripts/check/check-x.ts`. */
export const gateScript = (step: string) => `scripts/check/${step.replace(':', '-')}.ts`

/** A step of `check:changed`; `check:x` names a gate (`gateScript`). */
export type ChangedStep =
  | 'compile:caches'
  | 'check:lines'
  | 'check:cohesion'
  | 'check:held'
  | 'check:slow-tests'
  | 'format'
  | 'lint'
  | 'types'
  | 'duplicates'
  | 'check:unused'
  | (typeof TREE_GATES)[number]
  | 'rust'
  | 'golden'
  | 'check:material-reads'
  | 'tests'

/** The steps a push runs (`check:changed --push`): those that read the changed files alone, so that
 *  their time follows the change, never the size of the repository. Every other step builds, types
 *  or reads the whole tree: the pull request's CI runs it, away from the shared machine. */
const PUSH_STEPS: ReadonlySet<ChangedStep> = new Set([
  'check:lines',
  'format',
  'lint',
  'check:cohesion',
])

/** `steps`, those a push runs alone (`PUSH_STEPS`). */
export const pushSteps = (steps: readonly ChangedStep[]) =>
  steps.filter((step) => PUSH_STEPS.has(step))

/** The script that prints what each kind of material reads, and the table it prints:
 *  `check:changed` runs its check where a change reaches the script or touches the table
 *  (`probed`). */
export const MATERIAL_READS_SCRIPT = 'scripts/build/generate-material-reads.ts'
export const MATERIAL_READS_TABLE = 'packages/sdk-core/src/llm/materialReads.ts'

/**
 * The steps of `check:changed`, in order, for the `changed` paths (deleted ones included), of which
 * `existing` still exist; `tests` is the number of unit tests the change selects, and `probed`
 * whether the change reaches the probe of what each kind of material reads (`MATERIAL_READS_SCRIPT`).
 */
export function changedSteps(
  changed: readonly string[],
  existing: readonly string[],
  tests: number,
  probed = false,
): ChangedStep[] {
  const code = isCodeChange(changed)
  // The scene caches the selected tests read, first: a missing compiler stops the gate before
  // anything else runs (`check-changed.ts`), never after the tests have failed one by one.
  const steps: ChangedStep[] = tests ? ['compile:caches'] : []
  if (code) steps.push('check:lines')
  if (existing.some((file) => formatPattern.test(file))) steps.push('format')
  const sources = existing.some((file) => sourcePattern.test(file))
  if (sources) steps.push('lint')
  // The bound a runtime module answers to instead of the line count. It reads the functions the
  // branch changes, so a change elsewhere in the tree is never held to it.
  if (sources) steps.push('check:cohesion')
  if (code) steps.push('types')
  // What an engine module keeps between two calls outlives every session that wrote it: a change to
  // an engine source is read for the objects its functions write there (`check-held.ts`), a deleted
  // one, the gate's reading or its baseline for the names nothing writes any more.
  if (changed.some(heldReads)) steps.push('check:held')
  // The list of slow tests only shrinks, and names no test that is gone.
  if (changed.some((file) => file === SLOW_TESTS_LIST || isUnitTest(file)))
    steps.push('check:slow-tests')
  if (sources || existing.some((file) => file.endsWith('.rs'))) steps.push('duplicates')
  // A deleted source can leave an export only its tests used: any code change, deletions included.
  if (code) steps.push('check:unused')
  appendAll(steps, TREE_GATES)
  // The compiler embeds the message catalogue (`asset-compiler-rust/src/cli/messages.rs`). A golden
  // value alone is no Rust change: the `golden` step below holds it to the crates.
  if (existing.some((file) => file.endsWith('.rs') || file === MESSAGE_CATALOGUE))
    steps.push('rust')
  // A reference value changed: the crates' golden tests that read it hold it to the Rust; the
  // TypeScript ones, among the unit tests, hold the twins to it (`../native/golden-checks.ts`).
  if (changed.some((file) => GOLDEN.test(file))) steps.push('golden')
  // Its probe takes minutes: run only where a change reaches its code by a chain of imports.
  if (probed) steps.push('check:material-reads')
  if (tests) steps.push('tests')
  return steps
}
