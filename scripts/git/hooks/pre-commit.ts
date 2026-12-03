// Commits belong on a branch named <issue>-<short-name>; the files the commit holds are checked
// formatted (`scripts/lint/check-staged-format.ts`), the commit refused with the command to run
// where one is not — the hook writes nothing —, then the local pre-commit hook runs.
import { resolve } from 'node:path'
import { currentBranch, gate, refuse, runLocalHook } from './lib.ts'

// Nothing when detached (rebase, bisect, cherry-pick in progress), which is allowed.
const branch = currentBranch('.')
if (branch && !/^[0-9]+-/.test(branch))
  refuse(
    'commits belong on a branch named <issue>-<short-name>, cut from develop for one GitHub issue.',
  )
// What the commit holds is the index git hands its hook (`GIT_INDEX_FILE`), which `gate` keeps from
// its gates but this one: a commit by path (`git commit -- <paths>`) stages its files in an index
// of its own and commits that one.
const index = process.env.GIT_INDEX_FILE
gate(
  'node',
  ['scripts/lint/check-staged-format.ts'],
  index ? { GIT_INDEX_FILE: resolve(index) } : {},
)
runLocalHook('pre-commit', process.argv.slice(2))
