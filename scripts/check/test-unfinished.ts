// `pnpm run test:unfinished`: the tests of the behaviours not finished yet (`UNFINISHED_TESTS`),
// which `pnpm test` leaves out, run alone — and their list held true. Each test named there must
// still be run by its file and still fail: one that passes is finished and leaves the list, its
// test the suite's again; one no file runs any more was renamed or removed, and the list names
// nothing. Either fails this gate, a step of `validate` after the suite. Each test still red is
// printed with the first line of what it fails by: the work left. A sharded CI run holds the list
// on its first shard alone: the list is one, whatever share of the suite a job runs.
import { run } from 'node:test'
import { heavyStep } from '../native/heavy-lock.ts'
import { TEST_TIMEOUT_MS } from './green/runner-flags.ts'
import { testConcurrency } from './unit-tests.ts'
import { namedExactly, UNFINISHED_TESTS } from './unfinished-tests.ts'

/** The first line of what a test failed by: its own error's, under the runner's. */
function whyOf(error: Error): string {
  const own = error.cause instanceof Error ? error.cause : error
  return own.message.split('\n')[0]
}

/** Runs the unfinished tests, named `names`, alone, under the suite's concurrency and time limit:
 *  the names that passed — a skipped test among them, as the runner tells it —; by name, what each
 *  that failed failed by; and what failed that is none of them — a file that did not load, or
 *  stopped before its end —, each with what it failed by. */
async function ranUnfinished(names: ReadonlySet<string>) {
  const passed = new Set<string>()
  const failed = new Map<string, string>()
  const broken: string[] = []
  const events = run({
    files: Object.keys(UNFINISHED_TESTS),
    testNamePatterns: [...names].map((name) => new RegExp(namedExactly(name))),
    concurrency: testConcurrency(process.env),
    timeout: TEST_TIMEOUT_MS,
  })
  for await (const event of events) {
    if (event.type === 'test:pass') passed.add(event.data.name)
    else if (event.type === 'test:fail') {
      const { name, details } = event.data
      if (names.has(name)) failed.set(name, whyOf(details.error))
      else broken.push(`did not run to its end: ${name} (${whyOf(details.error)})`)
    }
  }
  return { passed, failed, broken }
}

const names = Object.values(UNFINISHED_TESTS).flat()
const shard = process.env.TRILLION3D_TEST_SHARD
if (!names.length) {
  console.log('No unfinished test: the list is empty.')
} else if (shard && !shard.startsWith('1/')) {
  console.log(`Unfinished tests: held true by the first shard, not by ${shard}.`)
} else {
  const { passed, failed, broken } = await heavyStep('test', () => ranUnfinished(new Set(names)))
  const wrong = [...broken]
  for (const [file, tests] of Object.entries(UNFINISHED_TESTS)) {
    console.log(file)
    for (const name of tests) {
      if (passed.has(name)) wrong.push(`passes now, take it off the list: ${name} (${file})`)
      else if (!failed.has(name)) wrong.push(`run by no file any more: ${name} (${file})`)
      else console.log(`  ✖ ${name}\n      ${failed.get(name)}`)
    }
  }
  // The exit code is set, the process left to end: an exit at once may cut what a pipe has not
  // read yet.
  if (wrong.length) {
    console.error(
      `The list of unfinished tests (scripts/check/unfinished-tests.ts) is not true:\n${wrong.join('\n')}`,
    )
    process.exitCode = 1
  } else
    console.log(`${names.length} unfinished tests, each still run by its file and still failing.`)
}
