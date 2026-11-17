// The pre-commit hook's format check (`scripts/git/hooks/pre-commit.ts`): what the commit holds —
// the files staged in the index git hands the hook (`GIT_INDEX_FILE`), a commit by path's own index
// included — is read by the formatters `format:check` reads it with, and the commit is refused with
// the command that formats them; the hook writes nothing, stages nothing. A file also changed
// outside that index is refused first: what the formatters read on disk would not be what the
// commit holds. A Rust file is read alone, never its crate (`rustFormat`): the crate's check reads
// every file of it on disk, so a file another hand has not committed would refuse this commit, and
// the crate's format command would rewrite that file mid-edit. The command printed for Rust,
// `--write <files>`, formats the files it names, each alone. A formatter that fails — a file it
// cannot parse, a tool that does not start — is said as its own failure, never as files to format.
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { formatPattern } from '../check/changed-steps.ts'
import { NATIVE_CRATES } from '../native/native-crates.ts'
import { runChecked } from '../check/run.ts'
import { gitPathsSync } from '../git/git-paths.ts'

/** Whether a formatter's check, `command`, finds its files formatted, its output shown as it runs:
 *  `false` at the exit that says one is not (`differs`). Any other end is the formatter's own
 *  failure — a file it cannot parse, a tool that does not start —: thrown, never said as files to
 *  format. */
export function formatCheck(command: string, args: readonly string[], differs: number) {
  const ended: { status?: number | null } = {}
  try {
    runChecked(command, args, {
      stdio: 'inherit',
      cmd: true,
      onResult: ({ status }) => {
        ended.status = status
      },
    })
    return true
  } catch (error) {
    if (ended.status === differs) return false
    throw error
  }
}

/** A formatter that failed, said as its own failure with its words — its output above, or the
 *  error's —, never as files to format; the run stops. */
function failed(error: unknown): never {
  console.error(
    `check-staged-format: a formatter failed, which says nothing of the files' format:\n${(error as Error).message}`,
  )
  process.exit(1)
}

/** The Rust files of `files` the formatter reads, each with its crate's folder: the repository's
 *  own crates' (`NATIVE_CRATES`), never a vendored crate's, kept as published
 *  (`native-crates.test.ts`). */
export const rustOf = (files: readonly string[]) =>
  files.flatMap((file) => {
    const crate = NATIVE_CRATES.find(({ path }) => file.startsWith(`${path}/`))
    return crate && file.endsWith('.rs') && !file.includes('/vendor/')
      ? [{ file, crate: crate.path }]
      : []
  })

/** The Rust file `file` of the crate in `crate` — both from `root` — as it stands (`text`) and as
 *  the formatter writes it (`formatted`). It is read alone, through the formatter's input, so no
 *  module it declares (`mod x;`) is read with it, with its crate's edition (its `Cargo.toml`) and
 *  the formatter's configuration nearest it, looked for from its folder up. A formatter that fails
 *  throws its own words. */
export function rustFormat(file: string, crate: string, root = '.') {
  const path = resolve(root, file)
  const manifest = readFileSync(join(root, crate, 'Cargo.toml'), 'utf8')
  const edition = /^edition\s*=\s*"(\d+)"/m.exec(manifest)?.[1]
  if (!edition) throw new Error(`${crate}/Cargo.toml names no edition`)
  const text = readFileSync(path, 'utf8')
  const done = spawnSync('rustfmt', ['--edition', edition, '--emit', 'stdout'], {
    input: text,
    encoding: 'utf8',
    cwd: dirname(path),
    maxBuffer: 1 << 30,
  })
  if (done.error) throw done.error
  if (done.status !== 0)
    throw new Error(`rustfmt failed on ${file} (${done.status}, ${done.signal}):\n${done.stderr}`)
  return { text, formatted: done.stdout }
}

const IGNORED = [
  '--ignore-path',
  '.gitignore',
  '--ignore-path',
  '.prettierignore',
  '--no-error-on-unmatched-pattern',
]

/** The hook's check of the files the commit holds. */
function check() {
  const staged = gitPathsSync(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'])
  const prettier = staged.filter((file) => formatPattern.test(file))
  const rust = rustOf(staged)
  const unstaged = new Set(gitPathsSync(['diff', '--name-only', '-z']))
  const partial = [...prettier, ...rust.map(({ file }) => file)].filter((file) =>
    unstaged.has(file),
  )
  if (partial.length) {
    console.error(
      `check-staged-format: these files differ from what the commit holds; commit them whole: ${partial.join(', ')}`,
    )
    process.exit(1)
  }
  const fixes: string[] = []
  try {
    // Prettier's check exits 1 where a file is not formatted, 2 where it failed.
    const args = ['exec', 'prettier', ...IGNORED, '--log-level', 'warn', '--check', ...prettier]
    if (prettier.length && !formatCheck('pnpm', args, 1))
      fixes.push(`pnpm exec prettier ${IGNORED.join(' ')} --write ${prettier.join(' ')}`)
    const rustFixes = rust.filter(({ file, crate }) => {
      const { text, formatted } = rustFormat(file, crate)
      return formatted !== text
    })
    if (rustFixes.length)
      fixes.push(
        `node scripts/lint/check-staged-format.ts --write ${rustFixes.map(({ file }) => file).join(' ')}`,
      )
  } catch (error) {
    failed(error)
  }
  if (fixes.length) {
    console.error(
      `check-staged-format: the commit holds files not formatted; run, then commit again:\n  ${fixes.join('\n  ')}`,
    )
    process.exit(1)
  }
}

/** `--write <files>`: each Rust file named, of the repository's own crates, written as the
 *  formatter writes it, alone (`rustFormat`). */
function write(files: readonly string[]) {
  const rust = rustOf(files)
  if (!files.length || rust.length !== files.length) {
    console.error(
      `check-staged-format --write: Rust files of the repository's own crates alone (${NATIVE_CRATES.map(({ path }) => path).join(', ')})`,
    )
    process.exit(2)
  }
  try {
    for (const { file, crate } of rust) {
      const { text, formatted } = rustFormat(file, crate)
      if (formatted !== text) writeFileSync(file, formatted)
    }
  } catch (error) {
    failed(error)
  }
}

if (import.meta.main) {
  if (process.argv[2] === '--write') write(process.argv.slice(3))
  else check()
}
