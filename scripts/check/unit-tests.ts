import { availableParallelism } from 'node:os'
import { heavyStep } from '../native/heavy-lock.ts'
import { run } from './run.ts'
import { namedExactly, unfinishedOf } from './unfinished-tests.ts'

/** Every maintained unit test: the one rule `pnpm test` and `check:changed` both read. */
export function isUnitTest(file: string): boolean {
  return /^(?:packages|bench|tests|scripts)\/.*\.test\.(?:ts|mts)$/.test(file)
}

/** The test processes a local run starts at once: one for two cores (`TRILLION3D_TEST_CONCURRENCY`
 *  overriding) — `node` would start one per core but one, which leaves nothing to the agents and
 *  the compiler beside it. */
export const localTestProcesses = (
  env: NodeJS.ProcessEnv,
  cores = availableParallelism(),
): string => env.TRILLION3D_TEST_CONCURRENCY || String(Math.max(1, Math.floor(cores / 2)))

/** The `node --test` flags of a run under `env`. A shard, `TRILLION3D_TEST_SHARD` (`2/3`), which
 *  `node` itself checks, runs its share of the one file list at full parallelism, as does any CI
 *  run. A local run keeps every test but caps its processes (`localTestProcesses`). */
export function testRunFlags(env: NodeJS.ProcessEnv, cores = availableParallelism()): string[] {
  if (env.TRILLION3D_TEST_SHARD) return [`--test-shard=${env.TRILLION3D_TEST_SHARD}`]
  if (env.CI) return []
  return [`--test-concurrency=${localTestProcesses(env, cores)}`]
}

/** The `node --test` flags that leave out of a run of `files` the tests of behaviours not finished
 *  yet which those files run (`UNFINISHED_TESTS`), each by its exact name: `pnpm run
 *  test:unfinished` runs them. */
export const unfinishedSkipFlags = (files: readonly string[]): string[] =>
  unfinishedOf(files).map((name) => `--test-skip-pattern=${namedExactly(name)}`)

/** Runs `files` under `node --test`, one heavy step on the machine, capped locally, the tests of
 *  behaviours not finished yet left out (`unfinishedSkipFlags`). */
export function runUnitTests(files: readonly string[]): void {
  const args = [
    '--experimental-strip-types',
    '--test',
    '--test-timeout=300000',
    ...testRunFlags(process.env),
    ...unfinishedSkipFlags(files),
    ...files,
  ]
  heavyStep('test', () => run(process.execPath, args))
}
