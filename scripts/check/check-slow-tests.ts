// `check:slow-tests`: the list of tests above the time budget only shrinks (`slow-tests.ts`). A step
// of `check:changed`, which alone knows the list the branch started from.
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { git } from '../git/git-paths.ts'
import { leftBaseAt, REPOSITORY_ROOT } from '../git/repository-files.ts'
import { listFaults, readSlowTests, SLOW_TESTS_LIST } from './slow-tests.ts'
import { isUnitTest } from './unit-tests.ts'

/** The list the branch started from; none where its base had no list yet. */
function baseList(): string[] | null {
  const base = leftBaseAt()
  if (!git(REPOSITORY_ROOT, 'ls-tree', '--name-only', base, SLOW_TESTS_LIST)) return null
  return JSON.parse(git(REPOSITORY_ROOT, 'show', `${base}:${SLOW_TESTS_LIST}`)) as string[]
}

const isTest = (file: string) => isUnitTest(file) && existsSync(resolve(REPOSITORY_ROOT, file))
const faults = listFaults(readSlowTests(), baseList(), isTest)
if (faults.length) {
  console.error(faults.map((fault) => `${SLOW_TESTS_LIST}: ${fault}`).join('\n'))
  process.exit(1)
}
