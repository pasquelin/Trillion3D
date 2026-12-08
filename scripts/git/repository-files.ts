import { existsSync, readFileSync, readdirSync, type PathLike } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { git, gitPaths, gitPathsSync } from './git-paths.ts'
import { localPaths } from './local-files.ts'

/** The repository's root folder, the one place every script, bench and test reads it from. */
export const REPOSITORY_ROOT = resolve(import.meta.dirname, '../..')

/** The TypeScript source folders of the packages, each its own namespace for the gates that read them. */
export const SOURCE_UNITS = [
  'packages/math/src',
  'packages/sdk-core/src',
  'packages/sdk-browser/src',
  'packages/sdk-node/src',
] as const

/** The unit a maintained file belongs to, or null when it belongs to none: the gates read the
 *  packages and leave the scripts, the tests and the bench to the gates that own them. */
export const unitOf = (file: string) =>
  SOURCE_UNITS.find((unit) => file.startsWith(unit + '/')) ?? null

/** The kinds of a TypeScript test module, the last part of its name before its extension: a test,
 *  a fixture, a bench's measure and a GPU proof. */
const TEST_KINDS = ['test', 'fixture', 'perf', 'gpu']
const TEST_TS = new RegExp(`\\.(?:${TEST_KINDS.join('|')})\\.m?ts$`)
const TEST_RS = /(?:^|\/)(?:tests?|\w+_tests?)(?:\.rs$|\/)/

/** The TypeScript test modules as globs, for a tool that reads globs alone (`eslint.config.ts`). */
export const TEST_TS_GLOBS = TEST_KINDS.map((kind) => `**/*.${kind}.{ts,mts}`)

/** Whether `file` is a test module, a fixture or a GPU proof, which may keep its own small copies. */
export const isTestModule = (file: string) =>
  file.endsWith('.rs') ? TEST_RS.test(file) : TEST_TS.test(file)

/** Shared tools inspect maintained files, never ignored personal files. */
export function repositoryFiles(directory = REPOSITORY_ROOT): string[] | null {
  if (!existsSync(resolve(directory, '.git'))) return null
  return [
    ...new Set(
      gitPathsSync(['ls-files', '-co', '--exclude-standard', '-z'], directory).filter((file) =>
        existsSync(resolve(directory, file)),
      ),
    ),
  ]
}

/** Our own submodule, the physics module (Trillion3D-Physics): its files are the tree's own code,
 *  which `repositoryFiles` does not list, git listing no submodule's content. */
export const OWN_SUBMODULE = 'packages/physics-jolt-wasm'
/** The library nested in `OWN_SUBMODULE`, Jolt, a library's code and never ours. */
export const OWN_SUBMODULE_LIBRARY = `${OWN_SUBMODULE}/JoltPhysics`

/** Whether the tree's `file` is our own submodule's, not its nested library's. */
export const isOwnSubmoduleFile = (file: string) =>
  file.startsWith(OWN_SUBMODULE + '/') && !(file + '/').startsWith(OWN_SUBMODULE_LIBRARY + '/')

/** Stops a tool that reads or writes `OWN_SUBMODULE` with the one command that checks it out, when
 *  it is not: a clone without `--recurse-submodules` leaves its folder empty. */
export function requireOwnSubmodule(directory = REPOSITORY_ROOT): void {
  // Its nested library too: an init without `--recursive` leaves Jolt's folder empty.
  if (
    ![OWN_SUBMODULE, OWN_SUBMODULE_LIBRARY].every((path) =>
      existsSync(resolve(directory, path, '.git')),
    )
  )
    throw new Error(
      `${OWN_SUBMODULE} (Trillion3D-Physics) is not checked out: run \`git submodule update --init --recursive\`.`,
    )
}

/** The maintained files of `OWN_SUBMODULE`, tracked or new, as paths of the repository at
 *  `directory`, its nested library left out; none while the submodule is not checked out. */
export function ownSubmoduleFiles(directory = REPOSITORY_ROOT): string[] {
  const inner = repositoryFiles(resolve(directory, OWN_SUBMODULE)) ?? []
  return inner.map((file) => `${OWN_SUBMODULE}/${file}`).filter(isOwnSubmoduleFile)
}

/** The base a branch is compared with: the one the pre-push hook names, else `develop`. */
const BASE_REF = process.env.TRILLION3D_BASE_REF ?? 'develop'

/** The files a branch changes against its base, untracked ones included. A rename is its two
 *  paths, the one left and the one taken, for every gate alike. */
export async function changedFiles(directory = REPOSITORY_ROOT): Promise<Set<string>> {
  const [diff, untracked] = await Promise.all([
    gitPaths(['diff', '--name-only', '--no-renames', '-z', BASE_REF, '--'], directory),
    gitPaths(['ls-files', '--others', '--exclude-standard', '-z'], directory),
  ])
  return new Set([...diff, ...untracked])
}

/** Lines of a file, first and last, both counted from 1. */
export type LineRange = readonly [number, number]

/** The lines each file of a `git diff -U0 --src-prefix=a/ --dst-prefix=b/` adds or changes, as
 *  ranges of the file as it now stands. A hunk that only removes lines touches the line before the
 *  gap and the one after it. A file moved with its text unchanged has no hunk, so it changes nothing.
 *  A file's header is read between its `diff --git` line and its first hunk only: an added line whose
 *  text begins with `++ ` is a line, never a header. */
export function addedLines(diff: string): Map<string, LineRange[]> {
  const ranges = new Map<string, LineRange[]>()
  let file: LineRange[] | null = null
  let header = false
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) {
      header = true
      file = null
    } else if (header && line.startsWith('+++ ')) {
      const path = line.slice(4)
      file = path === '/dev/null' ? null : (ranges.get(path.slice(2)) ?? [])
      if (file) ranges.set(path.slice(2), file)
    } else {
      const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line)
      if (!hunk) continue
      header = false
      if (!file) continue
      const first = Number(hunk[1])
      const count = hunk[2] === undefined ? 1 : Number(hunk[2])
      file.push(count ? [first, first + count - 1] : [Math.max(first, 1), first + 1])
    }
  }
  return ranges
}

/** The lines a branch adds or changes since it left its base (their merge base, so what the base
 *  gained since is not the branch's), working tree included, per file (`addedLines`). A file read
 *  as moved adds nothing by moving: this answers which lines changed, where `changedFiles` answers
 *  which files did. A file the branch adds, untracked ones included, is changed whole: `'all'`. */
export function changedLines(directory = REPOSITORY_ROOT): Map<string, LineRange[] | 'all'> {
  const since = git(directory, 'merge-base', BASE_REF, 'HEAD')
  const diff = git(
    directory,
    ...['-c', 'core.quotePath=false', 'diff', '-U0', '-M', '--no-color', '--no-ext-diff'],
    ...['--src-prefix=a/', '--dst-prefix=b/', since, '--'],
  )
  const changed: Map<string, LineRange[] | 'all'> = addedLines(diff)
  for (const file of gitPathsSync(['ls-files', '--others', '--exclude-standard', '-z'], directory))
    changed.set(file, 'all')
  return changed
}

/** The `.gitignore` local paths as globs: a bare name at any depth, a path from the root. */
export const localFileGlobs = (): string[] =>
  localPaths(REPOSITORY_ROOT).map((path) => (path.includes('/') ? path : `**/${path}`))

/**
 * The maintained sources a gate reads, as path -> text, from the extensions it names.
 *
 * A gate that walks the tree wants the same three lines every time: the repository root, its tracked
 * files, and a map of the ones it cares about. `jscpd` found the third of them copied between
 * `../check/check-helpers.ts` and `../check/check-cohesion.ts`, which is what it is for.
 */
export function sourceFilesOf(
  extensions: RegExp,
  directory = REPOSITORY_ROOT,
  keep: (file: string) => boolean = () => true,
): Map<string, string> {
  const tracked = repositoryFiles(directory)
  if (!tracked) throw new Error('Not a Git repository.')
  return new Map(
    tracked
      .filter((file) => extensions.test(file) && keep(file) && existsSync(resolve(directory, file)))
      .map((file): [string, string] => [file, readFileSync(resolve(directory, file), 'utf8')]),
  )
}

/** The JSON document at `path`. */
export const readJson = (path: PathLike) => JSON.parse(readFileSync(path, 'utf8'))

/** Every file under `directory`, depth first and sorted by name within a folder; a path for which
 *  `skip(path, name)` holds is left out, a folder with it. */
export function filesUnder(
  directory: string,
  skip: (path: string, name: string) => boolean = () => false,
): string[] {
  return readdirSync(directory, { withFileTypes: true })
    .sort((left, right) => left.name.localeCompare(right.name))
    .flatMap((entry) => {
      const path = join(directory, entry.name)
      if (skip(path, entry.name)) return []
      return entry.isDirectory() ? filesUnder(path, skip) : [path]
    })
}

/** `path` with forward slashes, the spelling of the repository's relative paths on every platform. */
export const posixPath = (path: string) => path.replaceAll('\\', '/')

/** `path`, named from the working directory as a build's metafile names a file, under `folder`. */
export const underFolder = (folder: string, path: string) =>
  posixPath(relative(folder, resolve(path)))
