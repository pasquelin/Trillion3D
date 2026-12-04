import { availableParallelism } from 'node:os'
import { heavyStep } from '../native/heavy-lock.ts'
import { run } from './run.ts'
import { unfinishedSkipFlags } from './unfinished-tests.ts'

/** Every maintained unit test: the one rule `pnpm test` and `check:changed` both read. */
export function isUnitTest(file: string): boolean {
  return /^(?:packages|bench|tests|scripts)\/.*\.test\.(?:ts|mts)$/.test(file)
}

/** The time limit of `node --test`, in milliseconds (`--test-timeout`): the suite's and
 *  `test:unfinished`'s alike. */
export const TEST_TIMEOUT_MS = 300_000

/** The test processes a run under `env` starts at once, `TRILLION3D_TEST_CONCURRENCY` where it is
 *  set: else `true`, every one `node` would, for a shard (`TRILLION3D_TEST_SHARD`) or any CI run;
 *  else one for two cores — `node` would start one per core but one, which leaves nothing to the
 *  agents and the compiler beside it. */
export function testConcurrency(
  env: NodeJS.ProcessEnv,
  cores = availableParallelism(),
): number | true {
  const asked = Number(env.TRILLION3D_TEST_CONCURRENCY)
  if (asked) return asked
  if (env.TRILLION3D_TEST_SHARD || env.CI) return true
  return Math.max(1, Math.floor(cores / 2))
}

/** The `node --test` flags of a run under `env`. A shard, `TRILLION3D_TEST_SHARD` (`2/3`), which
 *  `node` itself checks, runs its share of the one file list; a run caps its processes where
 *  `testConcurrency` says a number. */
export function testRunFlags(env: NodeJS.ProcessEnv, cores = availableParallelism()): string[] {
  const shard = env.TRILLION3D_TEST_SHARD ? [`--test-shard=${env.TRILLION3D_TEST_SHARD}`] : []
  const concurrency = testConcurrency(env, cores)
  return concurrency === true ? shard : [...shard, `--test-concurrency=${concurrency}`]
}

/** Runs `files` under `node --test`, one heavy step on the machine, capped locally, the tests of
 *  behaviours not finished yet left out (`unfinishedSkipFlags`). */
export function runUnitTests(files: readonly string[]): void {
  const args = [
    '--experimental-strip-types',
    '--test',
    `--test-timeout=${TEST_TIMEOUT_MS}`,
    ...testRunFlags(process.env),
    ...unfinishedSkipFlags(files),
    ...files,
  ]
  heavyStep('test', () => run(process.execPath, args))
}
