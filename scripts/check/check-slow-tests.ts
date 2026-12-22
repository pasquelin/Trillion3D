// `check:slow-tests`: the list of tests above the time budget only shrinks (`slow-tests.ts`), held
// to the one the branch started from (`TRILLION3D_BASE_REF`). A step of `check:changed` and of the CI.
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { git } from '../git/git-paths.ts'
import { leftBaseAt, REPOSITORY_ROOT } from '../git/repository-files.ts'
import { listFaults, readSlowTests, SLOW_TESTS_LIST } from './slow-tests.ts'
import { isUnitTest } from './unit-tests.ts'

const base = leftBaseAt()

/** The list the branch started from; none where its base had no list yet. */
function baseList(): string[] | null {
  if (!git(REPOSITORY_ROOT, 'ls-tree', '--name-only', base, SLOW_TESTS_LIST)) return null
  return JSON.parse(git(REPOSITORY_ROOT, 'show', `${base}:${SLOW_TESTS_LIST}`)) as string[]
}

/** The files git reads as moved since the base, new name to old: a new file it does not track yet is
 *  none (`git add -N`). */
function moves(): Map<string, string> {
  const args = ['diff', '-M', '--diff-filter=R', '--name-status', '-z', '--no-ext-diff', base, '--']
  const fields = git(REPOSITORY_ROOT, ...args).split('\0')
  const found = new Map<string, string>()
  for (let at = 0; at + 2 < fields.length; at += 3) found.set(fields[at + 2]!, fields[at + 1]!)
  return found
}

const isTest = (file: string) => isUnitTest(file) && existsSync(resolve(REPOSITORY_ROOT, file))
const faults = listFaults(readSlowTests(), baseList(), isTest, moves())
if (faults.length) {
  console.error(faults.map((fault) => `${SLOW_TESTS_LIST}: ${fault}`).join('\n'))
  process.exit(1)
}
