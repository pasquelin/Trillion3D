// The sources `check:held` reads (`check-held.ts`), and its baseline: where `check:changed` runs it
// (`changed-steps.ts`) reads the same list.

/** The baseline of the module states that may keep what a function writes, from the repository. */
export const HELD_BASELINE = 'scripts/check/check-held-baseline.json'

const ENGINE = /^packages\/(sdk-browser|sdk-core)\/src\/.*\.ts$/
const NOT_ENGINE = /\.(test|fixture|bench)\.ts$|\.d\.ts$/

/** Whether `path`, from the repository, is a source a page runs: the engine's, its tests, fixtures,
 *  benches and declarations left out. */
export const isHeldSource = (path: string) => ENGINE.test(path) && !NOT_ENGINE.test(path)

/** The gate's own files — its reading, the projects it reads and how it parses them, its baseline
 *  —: a change to one can report a write or a stale name where no engine source changed. */
const GATE = new Set([
  'scripts/check/check-held.ts',
  'scripts/check/held-states.ts',
  'scripts/check/held-sources.ts',
  'scripts/check/ts-projects.ts',
  'tsconfig.browser.json',
  'tsconfig.core.json',
  HELD_BASELINE,
])

/** Whether a change to `path` is read by `check:held`: an engine source, or the gate itself. */
export const heldReads = (path: string) => isHeldSource(path) || GATE.has(path)
