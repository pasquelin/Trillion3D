// A reporter of `node --test` that prints nothing and keeps the record of green tests
// (`record.ts`): beside the one a person reads, in the process that runs the test files.
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { TestEvent } from 'node:test/reporters'
import { underFolder } from '../../git/repository-files.ts'
import { UNFINISHED_TESTS } from '../unfinished-tests.ts'
import { environmentKey, inputReader, runRead } from './inputs.ts'
import { LOG_FOLDER, logName, type Line } from './log-lines.ts'
import { openRecord, recordPath } from './record.ts'

/** The counts `node --test` gives of one file. */
type Counts = Extract<TestEvent, { type: 'test:summary' }>['data']['counts']

/** Whether a file ran whole and passed: some test, and none failed, cancelled, skipped or to do. */
const ranWhole = (success: boolean, counts: Counts): boolean =>
  success && counts.passed > 0 && counts.passed === counts.tests

/** The lines of the log at `path`, none for a file that wrote none. */
function linesOf(path: string): Line[] {
  if (!existsSync(path)) return []
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Line)
}

/** Follows a run whose tests write their logs in `logs`, and records those of `root` it proves. */
function recorder(root: string, logs: string, env: NodeJS.ProcessEnv = process.env) {
  const record = openRecord(recordPath(root))
  const environment = environmentKey(root, env)
  const read = inputReader(env)
  // The files whose tests are done, by whether they ran whole; the process of one may still run.
  const pending = new Map<string, boolean>()
  const settle = (file: string, whole: boolean, last: boolean): void => {
    const log = join(logs, logName(file))
    const lines = linesOf(log)
    if (!last && lines.at(-1)?.[0] !== 'exit') return
    pending.delete(file)
    rmSync(log, { force: true })
    const run = runRead(root, lines, read)
    const test = underFolder(root, file)
    if (run.took) record.took(test, run.took)
    if ('unknown' in run) record.notGreen(test, run.unknown)
    else if (!whole) record.notGreen(test, 'a test failed, was skipped or is to do')
    else if (UNFINISHED_TESTS[test]) record.notGreen(test, 'an unfinished test was left out')
    else record.green(test, environment, run.digest, run.inputs)
  }
  const settleAll = (last: boolean): void => {
    for (const [file, whole] of pending) settle(file, whole, last)
  }
  return {
    event({ type, data }: TestEvent): void {
      if (type === 'test:summary' && data.file) {
        settleAll(false)
        pending.set(data.file, ranWhole(data.success, data.counts))
      }
      // A file that fails outside its tests, or once they are done, tells it by this event alone.
      else if (type === 'test:fail' && data.file) {
        pending.set(data.file, false)
      }
    },
    end: (): void => settleAll(true),
  }
}

export default async function* (source: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  const logs = process.env[LOG_FOLDER]
  if (!logs) return
  // Tests run from the root of their checkout.
  const { event, end } = recorder(process.cwd(), logs)
  for await (const each of source) event(each)
  end()
  // A reporter has to give text, were it none.
  yield ''
}
