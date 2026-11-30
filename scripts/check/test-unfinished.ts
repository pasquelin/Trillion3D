// `pnpm run test:unfinished`: the tests of the behaviours not finished yet (`UNFINISHED_TESTS`),
// which `pnpm test` leaves out, run alone — and their list held true. Each test named there must
// still be run by its file and still fail: one that passes is finished and leaves the list, its
// test the suite's again; one no file runs any more was renamed or removed, and the list names
// nothing. Either fails this gate, a step of `validate` after the suite. Each test still red is
// printed with the first line of what it fails by: the work left. A sharded CI run holds the list
// on its first shard alone: the list is one, whatever share of the suite a job runs.
import { run } from 'node:test'
import { heavyStep } from '../native/heavy-lock.ts'
import { localTestProcesses } from './unit-tests.ts'
import { namedExactly, UNFINISHED_TESTS } from './unfinished-tests.ts'

/** The first line of what a test failed by: its own error's, under the runner's. */
function whyOf(error: Error): string {
  const own = error.cause instanceof Error ? error.cause : error
  return own.message.split('\n')[0]
}

/** Runs the unfinished tests of `files`, named `names`, alone: the names that passed — a skipped
 *  test among them, as the runner tells it — and, by name, what each that failed failed by. */
async function ranUnfinished(files: readonly string[], names: readonly string[]) {
  const passed = new Set<string>()
  const failed = new Map<string, string>()
  const events = run({
    files: [...files],
    testNamePatterns: names.map((name) => new RegExp(namedExactly(name))),
    concurrency: process.env.CI ? true : Number(localTestProcesses(process.env)),
    timeout: 300_000,
  })
  for await (const event of events) {
    if (event.type === 'test:pass') passed.add(event.data.name)
    else if (event.type === 'test:fail')
      failed.set(event.data.name, whyOf(event.data.details.error))
  }
  return { passed, failed }
}

const shard = process.env.TRILLION3D_TEST_SHARD
if (shard && !shard.startsWith('1/')) {
  console.log(`Unfinished tests: held true by the first shard, not by ${shard}.`)
} else {
  const files = Object.keys(UNFINISHED_TESTS)
  const names = Object.values(UNFINISHED_TESTS).flat()
  const { passed, failed } = await heavyStep('test', () => ranUnfinished(files, names))
  const wrong: string[] = []
  for (const [file, tests] of Object.entries(UNFINISHED_TESTS)) {
    console.log(file)
    for (const name of tests) {
      if (passed.has(name)) wrong.push(`passes now, take it off the list: ${name} (${file})`)
      else if (!failed.has(name)) wrong.push(`run by no file any more: ${name} (${file})`)
      else console.log(`  ✖ ${name}\n      ${failed.get(name)}`)
    }
  }
  if (wrong.length) {
    console.error(
      `The list of unfinished tests (scripts/check/unfinished-tests.ts) is not true:\n${wrong.join('\n')}`,
    )
    process.exit(1)
  }
  console.log(`${names.length} unfinished tests, each still run by its file and still failing.`)
}
