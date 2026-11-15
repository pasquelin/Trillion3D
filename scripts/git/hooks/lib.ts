// Shared by the tracked git hooks: every change reaches develop/main through an issue and a pull
// request, whoever (or whatever) types the command. Each file of `.githooks/` is a one-line shim
// onto a script of this folder, since git needs an executable there; `pnpm install` activates
// them (`git config core.hooksPath .githooks`, scripts/dev/setup-development.ts). Git runs a hook from
// the worktree root. Each hook ends by delegating to the hook of the same name installed locally
// in .git/hooks, so core.hooksPath preserves personal hooks.
import { spawnSync, type SpawnSyncOptions } from 'node:child_process'
import { accessSync, constants, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { git } from '../git-paths.ts'
import { runChecked } from '../../check/run.ts'

/**
 * The branch checked out at `root`, named even before its first commit; empty when detached
 * (rebase, bisect, cherry-pick in progress) or when git cannot answer. `symbolic-ref` is known to
 * every git, where `branch --show-current` needs 2.22: an older git never stops the hook.
 */
export function currentBranch(root: string): string {
  try {
    return git(root, 'symbolic-ref', '--short', '-q', 'HEAD')
  } catch {
    return ''
  }
}

/** Stops the git command with its reason. */
export function refuse(reason: string): never {
  process.stderr.write(`git hook: ${reason}\n`)
  process.exit(1)
}

/**
 * Runs a gate of the repository from the worktree root, when the checkout has it (a repository
 * that only copies the hooks has none), and stops the git command when it fails.
 */
export function gate(command: string, args: string[], env: Record<string, string> = {}): void {
  if (!existsSync(args[0])) return
  // Git hands its hooks `GIT_DIR`, `GIT_INDEX_FILE` and the like: a test that makes a repository of
  // its own must not inherit them, or its git commands act on this one.
  const own = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
  )
  try {
    runChecked(command, args, { stdio: 'inherit', env: { ...own, ...env } })
  } catch {
    refuse(`${args[0]} failed: fix it before this command goes through.`)
  }
}

/** The file under the git dir where the pre-commit names the files its gates staged again, each
 *  with the blob it held before (`noteRestaged`), for the post-commit (`followRestaged`). */
const RESTAGED = 'trillion3d-restaged'

/** The blob each of `paths` holds in the index git hands this hook (`GIT_INDEX_FILE`), by path. */
export function indexBlobs(paths: readonly string[]): Map<string, string> {
  const blobs = new Map<string, string>()
  if (!paths.length) return blobs
  for (const line of git('.', 'ls-files', '-s', '--', ...paths).split('\n')) {
    const tab = line.indexOf('\t')
    if (tab > 0) blobs.set(line.slice(tab + 1), line.slice(0, tab).split(' ')[1]!)
  }
  return blobs
}

/** The files staged in the hook's index, and their blobs, before its gates run. */
export function stagedBlobs() {
  const staged = git('.', 'diff', '--cached', '--name-only', '--diff-filter=ACMR')
    .split('\n')
    .filter(Boolean)
  return indexBlobs(staged)
}

/** Names, for the post-commit, the files of `before` a gate staged again, each with its blob
 *  before; none, no file. */
export function noteRestaged(before: ReadonlyMap<string, string>) {
  const record = git('.', 'rev-parse', '--git-path', RESTAGED)
  const now = indexBlobs([...before.keys()])
  const lines = [...before]
    .filter(([path, blob]) => now.get(path) !== blob)
    .map(([path, blob]) => `${blob}\t${path}\n`)
  if (lines.length) writeFileSync(record, lines.join(''))
  else rmSync(record, { force: true })
}

/**
 * After a commit, the files its pre-commit's gates staged again (`noteRestaged`) whose entry in the
 * real index still holds the blob they held before take the commit's: a commit by path stages its
 * files in an index of its own and leaves the real one as it stood before its hook, so a file the
 * hook formatted would stay staged there unformatted, and a later commit would take that. An entry
 * staged otherwise since is left as it is.
 */
export function followRestaged() {
  const record = git('.', 'rev-parse', '--git-path', RESTAGED)
  if (!existsSync(record)) return
  const restaged = readFileSync(record, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line): [blob: string, path: string] => {
      const tab = line.indexOf('\t')
      return [line.slice(0, tab), line.slice(tab + 1)]
    })
  rmSync(record, { force: true })
  const now = indexBlobs(restaged.map(([, path]) => path))
  const stale = restaged.filter(([blob, path]) => now.get(path) === blob).map(([, path]) => path)
  if (stale.length) git('.', 'reset', '-q', '--', ...stale)
}

/**
 * Runs the tool-installed hook `name` with the hook's own arguments, stdin forwarded as received
 * (or `input` when the hook already read it), and exits with its status when it fails. Hooks live
 * in the common dir (also from a linked worktree); --git-path would answer with core.hooksPath.
 */
export function runLocalHook(name: string, args: string[], input?: string): void {
  const hook = join(git('.', 'rev-parse', '--git-common-dir'), 'hooks', name)
  try {
    accessSync(hook, constants.X_OK)
  } catch {
    return
  }
  const stdin = input === undefined ? 'inherit' : 'pipe'
  const options: SpawnSyncOptions = { input, stdio: [stdin, 'inherit', 'inherit'] }
  let run = spawnSync(hook, args, options)
  // A hook the system cannot start by itself (no shebang, or a script on Windows) is started by
  // sh, as the former shell hooks did: sh reads its shebang, or runs it as a shell script.
  if (run.error) run = spawnSync('sh', ['-c', '"$0" "$@"', hook, ...args], options)
  if (run.error) throw run.error
  if (run.status !== 0) process.exit(run.status ?? 1)
}
