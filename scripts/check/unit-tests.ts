import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { REPOSITORY_ROOT, underFolder } from '../git/repository-files.ts'
import { heavyStep } from '../native/heavy-lock.ts'
import { LOG_FOLDER } from './green/log-lines.ts'
import { greenAmong, recordPath } from './green/record.ts'
import { RUNNER_FLAGS } from './green/runner-flags.ts'
import { UNFINISHED_TESTS, unfinishedSkipFlags } from './unfinished-tests.ts'

/** Every maintained unit test: the one rule `pnpm test` and `check:changed` both read. */
export function isUnitTest(file: string): boolean {
  return /^(?:packages|bench|tests|scripts)\/.*\.test\.(?:ts|mts)$/.test(file)
}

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

/** The arguments of the one `node --test` that runs `files` under `env`, the tests of behaviours not
 *  finished yet left out (`unfinishedSkipFlags`). A run that keeps the record watches what each test
 *  reads (`green/observe.ts`) and adds a silent reporter beside the usual one. */
function unitTestArgs(files: readonly string[], env: NodeJS.ProcessEnv): string[] {
  const watched = keepsRecord(env)
    ? [
        `--import=${pathToFileURL(resolve(REPOSITORY_ROOT, 'scripts/check/green/observe.ts'))}`,
        ...['spec', resolve(REPOSITORY_ROOT, 'scripts/check/green/reporter.ts')].flatMap(
          (reporter) => [`--test-reporter=${reporter}`, '--test-reporter-destination=stdout'],
        ),
      ]
    : []
  return [
    ...watched,
    ...RUNNER_FLAGS,
    ...testRunFlags(env),
    ...unfinishedSkipFlags(files),
    ...files,
  ]
}

/** The runs of `node --test` that run `files` under `env`, by their arguments. One for the CI. Where
 *  the record is kept, the files with an unfinished test run apart: a test is left out by its name,
 *  in every file of its run, and a red one of the same name elsewhere would pass for green. */
export function unitTestRuns(files: readonly string[], env: NodeJS.ProcessEnv): string[][] {
  if (!keepsRecord(env)) return [unitTestArgs(files, env)]
  const isUnfinished = (file: string) => !!UNFINISHED_TESTS[file]
  return [files.filter((file) => !isUnfinished(file)), files.filter(isUnfinished)]
    .filter((run) => run.length)
    .map((run) => unitTestArgs(run, env))
}

/** `files` without those already green on what they read (`green/record.ts`), told in one line;
 *  every file where the record is not kept, and those of `again` in any case. */
export function leaveGreen(
  files: readonly string[],
  again: ReadonlySet<string> = new Set(),
  env: NodeJS.ProcessEnv = process.env,
  root = REPOSITORY_ROOT,
): readonly string[] {
  if (!keepsRecord(env)) return files
  const asked = files.filter((file) => !again.has(file))
  const green = greenAmong(root, asked, env)
  if (green.size)
    console.log(
      `Already green on the same inputs, not run again: ${green.size} of ${files.length} test files ` +
        `(to run them all the same, delete ${underFolder(root, recordPath(root))}).`,
    )
  return files.filter((file) => !green.has(file))
}

/** Runs `files` under `node --test`, one heavy step on the machine, capped locally; of them, only
 *  those `choose` keeps once the machine is free: what they read may change while they wait. Ends
 *  this process when a test fails, every run made. */
export function runUnitTests(
  files: readonly string[],
  choose: (files: readonly string[]) => readonly string[] = (all) => all,
): void {
  heavyStep('test', () => {
    const chosen = choose(files)
    // Without a file, `node --test` would look for tests by itself.
    if (!chosen.length) return
    const env = { ...process.env }
    // Beside the record, out of git's sight.
    const folder = dirname(recordPath(REPOSITORY_ROOT))
    if (keepsRecord(env)) {
      mkdirSync(folder, { recursive: true })
      // The logs of a run that was killed: this one holds the machine alone.
      for (const left of readdirSync(folder).filter((name) => name.startsWith('logs-')))
        rmSync(join(folder, left), { recursive: true, force: true })
      env[LOG_FOLDER] = mkdtempSync(join(folder, 'logs-'))
    }
    let failed = 0
    for (const args of unitTestRuns(chosen, env)) {
      const { status, error } = spawnSync(process.execPath, args, { env, stdio: 'inherit' })
      if (error) throw error
      failed ||= status ?? 1
    }
    if (env[LOG_FOLDER]) rmSync(env[LOG_FOLDER], { recursive: true, force: true })
    if (failed) process.exit(failed)
  })
}
