import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { REPOSITORY_ROOT, underFolder } from '../git/repository-files.ts'
import { heavyStep } from '../native/heavy-lock.ts'
import { LOG_FOLDER } from './green/log-lines.ts'
import { greenAmong, recordPath } from './green/record.ts'
import { run } from './run.ts'
import { unfinishedSkipFlags } from './unfinished-tests.ts'

/** Every maintained unit test: the one rule `pnpm test` and `check:changed` both read. */
export function isUnitTest(file: string): boolean {
  return /^(?:packages|bench|tests|scripts)\/.*\.test\.(?:ts|mts)$/.test(file)
}

/** The time limit of `node --test`, in milliseconds (`--test-timeout`): the suite's and
 *  `test:unfinished`'s alike. */
export const TEST_TIMEOUT_MS = 300_000

/** The test processes a run under `env` starts at once: `true`, every one `node` would, for a
 *  shard (`TRILLION3D_TEST_SHARD`) or any CI run; else one for two cores
 *  (`TRILLION3D_TEST_CONCURRENCY` overriding) — `node` would start one per core but one, which
 *  leaves nothing to the agents and the compiler beside it. */
export function testConcurrency(
  env: NodeJS.ProcessEnv,
  cores = availableParallelism(),
): number | true {
  if (env.TRILLION3D_TEST_SHARD || env.CI) return true
  return Number(env.TRILLION3D_TEST_CONCURRENCY) || Math.max(1, Math.floor(cores / 2))
}

/** The `node --test` flags of a run under `env`. A shard, `TRILLION3D_TEST_SHARD` (`2/3`), which
 *  `node` itself checks, runs its share of the one file list; a local run keeps every test but
 *  caps its processes (`testConcurrency`). */
export function testRunFlags(env: NodeJS.ProcessEnv, cores = availableParallelism()): string[] {
  if (env.TRILLION3D_TEST_SHARD) return [`--test-shard=${env.TRILLION3D_TEST_SHARD}`]
  const concurrency = testConcurrency(env, cores)
  return concurrency === true ? [] : [`--test-concurrency=${concurrency}`]
}

/** Whether a run under `env` keeps and reads the record of green tests (`green/record.ts`): never
 *  the CI, whose run is the proof the record stands in for. */
export const keepsRecord = (env: NodeJS.ProcessEnv): boolean =>
  !env.CI && !env.TRILLION3D_TEST_SHARD

/** The arguments of the `node --test` that runs `files` under `env`, the tests of behaviours not
 *  finished yet left out (`unfinishedSkipFlags`). A run that keeps the record watches what each test
 *  reads (`green/observe.ts`) and adds a silent reporter beside the usual one. */
export function unitTestArgs(files: readonly string[], env: NodeJS.ProcessEnv): string[] {
  const watched = keepsRecord(env)
    ? [
        `--import=${pathToFileURL(resolve(REPOSITORY_ROOT, 'scripts/check/green/observe.ts'))}`,
        ...['spec', resolve(REPOSITORY_ROOT, 'scripts/check/green/reporter.ts')].flatMap(
          (reporter) => [`--test-reporter=${reporter}`, '--test-reporter-destination=stdout'],
        ),
      ]
    : []
  return [
    '--experimental-strip-types',
    ...watched,
    '--test',
    `--test-timeout=${TEST_TIMEOUT_MS}`,
    ...testRunFlags(env),
    ...unfinishedSkipFlags(files),
    ...files,
  ]
}

/** `files` without those already green on what they read (`green/record.ts`), told in one line;
 *  every file where the record is not kept. */
export function leaveGreen(files: readonly string[], env: NodeJS.ProcessEnv = process.env) {
  if (!keepsRecord(env)) return files
  const green = greenAmong(REPOSITORY_ROOT, files, env)
  if (green.size)
    console.log(
      `Already green on the same inputs, not run again: ${green.size} of ${files.length} test files ` +
        `(to run them all the same, delete ${underFolder(REPOSITORY_ROOT, recordPath(REPOSITORY_ROOT))}).`,
    )
  return files.filter((file) => !green.has(file))
}

/** Runs `files` under `node --test`, one heavy step on the machine, capped locally; of them, only
 *  those `choose` keeps once the machine is free: what they read may change while they wait.
 *  Returns the files it ran. */
export function runUnitTests(
  files: readonly string[],
  choose: (files: readonly string[]) => readonly string[] = (all) => all,
): readonly string[] {
  return heavyStep('test', () => {
    const chosen = choose(files)
    // Without a file, `node --test` would look for tests by itself.
    if (!chosen.length) return chosen
    if (!keepsRecord(process.env)) {
      run(process.execPath, unitTestArgs(chosen, process.env))
      return chosen
    }
    // Beside the record, out of git's sight.
    const folder = dirname(recordPath(REPOSITORY_ROOT))
    mkdirSync(folder, { recursive: true })
    const logs = mkdtempSync(join(folder, 'logs-'))
    const removed = () => rmSync(logs, { recursive: true, force: true })
    // `run` ends this process when a test fails.
    process.once('exit', removed)
    run(process.execPath, unitTestArgs(chosen, process.env), { ...process.env, [LOG_FOLDER]: logs })
    process.off('exit', removed)
    removed()
    return chosen
  })
}
