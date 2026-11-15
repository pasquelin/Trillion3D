// Commits belong on a branch named <issue>-<short-name>; the staged files are formatted
// (`scripts/lint/format-staged.ts`), then the local pre-commit hook runs.
import { resolve } from 'node:path'
import { currentBranch, gate, noteRestaged, refuse, runLocalHook, stagedBlobs } from './lib.ts'

// Nothing when detached (rebase, bisect, cherry-pick in progress), which is allowed.
const branch = currentBranch('.')
if (branch && !/^[0-9]+-/.test(branch))
  refuse(
    'commits belong on a branch named <issue>-<short-name>, cut from develop for one GitHub issue.',
  )
// The staged files are those of the index git hands its hook (`GIT_INDEX_FILE`), which `gate`
// keeps from its gates but this one: a commit by path (`git commit -- <paths>`) stages them in an
// index of its own and commits that one, the real index locked meanwhile; the files the gate
// staged again are named for the post-commit, which gives the real index their commit's blobs.
const index = process.env.GIT_INDEX_FILE
const staged = stagedBlobs()
gate('node', ['scripts/lint/format-staged.ts'], index ? { GIT_INDEX_FILE: resolve(index) } : {})
noteRestaged(staged)
runLocalHook('pre-commit', process.argv.slice(2))
