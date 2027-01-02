import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { unitTestRuns } from '../unit-tests.ts'
import { LOG_FOLDER } from './log-lines.ts'
import { greenAmong } from './record.ts'

/** What every test file of a checkout starts with. */
export const HEAD = "import { test } from 'node:test'\nimport fs from 'node:fs'\n"

/** A small checkout of its own in the system's temporary folder, whose tests are run really, by the
 *  commands `check:changed` uses, and whose record is then asked which of them still stand. */
export function checkout() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'green-record-')))
  const env: NodeJS.ProcessEnv = { ...process.env, TRILLION3D_TEST_CONCURRENCY: '4' }
  // The test that opens it is itself run by `node --test`, watched or not, on a machine or the CI.
  for (const name of ['CI', 'TRILLION3D_TEST_SHARD', 'NODE_TEST_CONTEXT', LOG_FOLDER])
    delete env[name]
  const write = (file: string, text: string): void => {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), text)
  }
  return {
    ...{ root, env, write },
    /** Writes `files`, and waits: one written as a run begins counts as changed under it. */
    async fill(files: Readonly<Record<string, string>>): Promise<void> {
      for (const [file, text] of Object.entries(files)) write(file, text)
      await delay(200)
    },
    /** Runs `tests` under `under`: what the runs print, and whether all passed. */
    run(tests: readonly string[], under = env): { stdout: string; passed: boolean } {
      const logs = mkdtempSync(join(root, 'logs-'))
      const runs = unitTestRuns(tests, under).map((args) =>
        spawnSync(process.execPath, args, {
          cwd: root,
          env: { ...under, [LOG_FOLDER]: logs },
          encoding: 'utf8',
        }),
      )
      return {
        stdout: runs.map(({ stdout }) => stdout).join(''),
        passed: runs.every(({ status }) => status === 0),
      }
    },
    /** The tests of `tests` still green under `under`, sorted. */
    green: (tests: readonly string[], under = env) => [...greenAmong(root, tests, under)].sort(),
    remove: () => rmSync(root, { recursive: true, force: true }),
  }
}
