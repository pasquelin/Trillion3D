// The pre-commit hook's format check (`scripts/git/hooks/pre-commit.ts`): what the commit holds —
// the files staged in the index git hands the hook (`GIT_INDEX_FILE`), a commit by path's own index
// included — is read by the formatters `format:check` reads it with, and the commit is refused with
// the command that formats them; nothing is written, nothing staged. A file also changed outside
// that index is refused first: what the formatters read on disk would not be what the commit holds.
import { formatPattern } from '../check/changed-steps.ts'
import { NATIVE_CRATES } from '../native/native-crates.ts'
import { runChecked } from '../check/run.ts'
import { git } from '../git/git-paths.ts'

const paths = (...args: string[]) =>
  git(process.cwd(), ...args)
    .split('\n')
    .filter(Boolean)

/** Whether `command` ends well, its output shown as it runs. */
function passes(command: string, args: string[]) {
  try {
    runChecked(command, args, { stdio: 'inherit', cmd: true })
    return true
  } catch {
    return false
  }
}

const staged = paths('diff', '--cached', '--name-only', '--diff-filter=ACMR')
const prettier = staged.filter((file) => formatPattern.test(file))
const crates = NATIVE_CRATES.map((crate) => crate.path).filter((crate) =>
  staged.some((file) => file.startsWith(`${crate}/`)),
)
const rust = staged.filter((file) => file.endsWith('.rs') && crates.some((c) => file.startsWith(c)))

const unstaged = new Set(paths('diff', '--name-only'))
const partial = [...prettier, ...rust].filter((file) => unstaged.has(file))
if (partial.length) {
  console.error(
    `check-staged-format: these files differ from what the commit holds; commit them whole: ${partial.join(', ')}`,
  )
  process.exit(1)
}

const IGNORED = [
  '--ignore-path',
  '.gitignore',
  '--ignore-path',
  '.prettierignore',
  '--no-error-on-unmatched-pattern',
]
const fixes: string[] = []
if (
  prettier.length &&
  !passes('pnpm', ['exec', 'prettier', ...IGNORED, '--log-level', 'warn', '--check', ...prettier])
)
  fixes.push(`pnpm exec prettier ${IGNORED.join(' ')} --write ${prettier.join(' ')}`)
for (const crate of crates)
  if (!passes('cargo', ['fmt', '--all', '--check', '--manifest-path', `${crate}/Cargo.toml`]))
    fixes.push(`cargo fmt --all --manifest-path ${crate}/Cargo.toml`)
if (fixes.length) {
  console.error(
    `check-staged-format: the commit holds files not formatted; run, then commit again:\n  ${fixes.join('\n  ')}`,
  )
  process.exit(1)
}
