// The engine a bench run measures: a checkout of the repository, by default this one, and a clean
// commit of it — a run reads the sources as they are on disk, and a file another session is
// writing would make its numbers no commit's —, or a commit of this repository exported out of git
// into a folder of its own (`commitEngine`), which no one writes while the run reads it. Two
// engines, one scenario: an A/B. The Node bench and the site play read their engines here.
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { PHYSICS_LIBRARY, REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { git } from '../../../scripts/git/git-paths.ts'
import { processAlive } from '../../../scripts/native/machine-lock.ts'

/** What the engine and the pages it runs are read from. */
export type EngineRoot = { root: string; commit: string; subject: string; dirty: string[] }

/** An engine as a report names it: its commit, its subject, where it was read. */
export const engineName = ({ root, commit, subject }: EngineRoot) =>
  `${commit.slice(0, 10)} “${subject}” (${root})`

/** Whether `dir`, from the working directory, holds an engine (`packages/sdk-browser/src/index.ts`). */
export const holdsEngine = (dir: string) =>
  existsSync(join(resolve(dir), 'packages', 'sdk-browser', 'src', 'index.ts'))

/** What `git` says in `root`, `null` where it cannot. */
export function gitSays(root: string, ...args: string[]) {
  try {
    return git(root, ...args)
  } catch {
    return null
  }
}

/** Whether `dir` is the root of its own git repository, not a folder inside another. */
export function repositoryRoot(dir: string) {
  if (!existsSync(dir)) return false
  const top = gitSays(dir, 'rev-parse', '--show-toplevel')
  return top !== null && realpathSync(top) === realpathSync(dir)
}

/** The file an exported engine names its commit and subject in (`commitEngine`): an export is no
 *  checkout git can name, and a run's children read the engine their parent exported. */
const EXPORTED = 'engine-commit.json'

/**
 * The checkout at `dir` (the bench's own repository when unset): its commit, and the files of the
 * engine and the bench's scene kit that differ from it. A run on a dirty checkout is refused unless
 * `dirtyOk`, and one whose submodule is empty always (`refuseEmpty`). An export of a commit (`commitEngine`) is named by the commit it holds, never dirty.
 */
export function engineRoot(dir: string | undefined, dirtyOk: boolean): EngineRoot {
  const root = resolve(dir ?? REPOSITORY_ROOT)
  if (!holdsEngine(root))
    throw new Error(`BENCH_ENGINE: ${root} holds no engine (packages/sdk-browser/src/index.ts)`)
  const exported = join(root, EXPORTED)
  if (existsSync(exported)) {
    const { commit, subject } = JSON.parse(readFileSync(exported, 'utf8')) as EngineRoot
    return { root, commit, subject, dirty: [] }
  }
  refuseEmpty(root)
  const dirty = git(root, 'status', '--porcelain', '--', 'packages', join('bench', 'kit'))
    .split('\n')
    .filter(Boolean)
    // Scene caches are built beside the scenes and never committed.
    .filter((line) => !/\/cache(-none)?\/?$/.test(line))
  if (dirty.length && !dirtyOk)
    throw new Error(
      `BENCH_ENGINE_DIRTY: ${root} has ${dirty.length} changed engine or scene kit files (${dirty
        .slice(0, 3)
        .join('; ')}…): measure a commit (--engine <commit>) or a clean checkout, or --dirty`,
    )
  return {
    root,
    commit: git(root, 'rev-parse', 'HEAD'),
    subject: git(root, 'log', '-1', '--format=%s'),
    dirty,
  }
}

/** What an export of a commit always holds: the engine's packages, the package's manifest the
 *  engine reads its version in (`SDK_VERSION`), and the bench's kit the pages (and the site's kit)
 *  read. */
const ENGINE_PARTS = ['packages', 'package.json', 'bench/kit']

/** Jolt Physics' own sources, a submodule of the physics library — of this repository before the
 *  library was one —: only a build reads them, so no export holds them. */
export const JOLT = `${PHYSICS_LIBRARY}/JoltPhysics`

/** A submodule a commit pins: its path, the commit pinned, and a checkout of it on this machine
 *  that holds that commit, `null` where none does. */
interface Submodule {
  path: string
  pin: string
  folder: string | null
}

/**
 * The submodules `commit` of `repository` pins in `parts` but `JOLT`, each looked for in that
 * checkout, then in the repository's other worktrees: a new worktree's are empty, and a checkout
 * holds the commits its last fetch brought. One nested in a submodule is not listed.
 */
export function submodulesOf(repository: string, commit: string, parts: readonly string[]) {
  const entries = git(repository, 'ls-tree', '-r', commit, '--', ...parts)
  const pins = Array.from(entries.matchAll(/^160000 commit (\w+)\t(.+)$/gm), ([, pin, path]) => ({
    path: path!,
    pin: pin!,
  })).filter(({ path }) => path !== JOLT)
  if (!pins.length) return []
  const worktrees = git(repository, 'worktree', 'list', '--porcelain').matchAll(/^worktree (.+)$/gm)
  const roots = [repository, ...Array.from(worktrees, ([, root]) => root!)]
  return pins.map(({ path, pin }): Submodule => {
    const holds = (folder: string) =>
      repositoryRoot(folder) && gitSays(folder, 'cat-file', '-e', `${pin}^{commit}`) !== null
    return { path, pin, folder: roots.map((root) => join(root, path)).find(holds) ?? null }
  })
}

/** The command that fills the submodule `path` of the checkout at `root`. */
const fillCommand = (root: string, path: string) => `git -C ${root} submodule update --init ${path}`

/** Refuses a submodule of `commit` whose pinned commit no checkout here holds, with the command
 *  that brings it into `repository`, never into another session's worktree: a run fetches nothing. */
function refuseMissing({ path, pin }: Submodule, repository: string, commit: string) {
  const own = join(repository, path)
  const command = repositoryRoot(own)
    ? `git -C ${own} fetch origin ${pin}`
    : fillCommand(repository, path)
  throw new Error(
    `BENCH_ENGINE: the commit ${commit} pins ${path} at ${pin}, which no checkout here holds.\nRun: ${command}`,
  )
}

/** Refuses the checkout at `root` where a submodule of its engine is an empty folder, as a new
 *  worktree's is: it would play without its physics. */
function refuseEmpty(root: string) {
  const empty = submodulesOf(root, 'HEAD', ['packages']).find(({ path }) => {
    const folder = join(root, path)
    return !existsSync(folder) || !readdirSync(folder).length
  })
  if (empty)
    throw new Error(
      `BENCH_ENGINE: ${join(root, empty.path)} is empty.\nRun: ${fillCommand(root, empty.path)}`,
    )
}

/**
 * The paths `parts` of the commit `commit` of `repository`, out of git (`git archive`, no checkout
 * made) into `into`, its submodules' files at the commits it pins among them, which an archive
 * leaves out — all but `JOLT`; one held nowhere here is refused before anything is written
 * (`refuseMissing`). Each archive is written beside `into`, in a folder made first, and removed, its
 * extraction failed or not.
 */
export function exportCommit(
  commit: string,
  parts: readonly string[],
  into: string,
  repository = REPOSITORY_ROOT,
) {
  const submodules = submodulesOf(repository, commit, parts)
  const missing = submodules.find(({ folder }) => !folder)
  if (missing) refuseMissing(missing, repository, commit)
  const tar = `${into}.tar`
  mkdirSync(into, { recursive: true })
  const unpack = (from: string, ...what: string[]) => {
    git(from, 'archive', '--format=tar', `--output=${tar}`, ...what)
    execFileSync('tar', ['-xf', tar, '-C', into])
  }
  try {
    unpack(repository, commit, ...parts)
    for (const { path, pin, folder } of submodules) unpack(folder!, `--prefix=${path}/`, pin)
  } finally {
    rmSync(tar, { force: true })
  }
}

/**
 * The engine sources of the commit `ref` of this repository, out of git into `into`
 * (`exportCommit`): the packages, the physics library's among them, the bench's kit, and of `more`
 * — the third parties' notices always — the paths the commit has; the export names its commit
 * (`EXPORTED`).
 */
export function commitEngine(ref: string, into: string, more: readonly string[] = []): EngineRoot {
  const commit = git(REPOSITORY_ROOT, 'rev-parse', '--verify', `${ref}^{commit}`)
  const held = ['THIRD_PARTY_NOTICES.md', ...more].filter(
    (path) => gitSays(REPOSITORY_ROOT, 'cat-file', '-e', `${commit}:${path}`) !== null,
  )
  exportCommit(commit, [...ENGINE_PARTS, ...held], into)
  if (!holdsEngine(into)) throw new Error(`BENCH_ENGINE: the commit ${commit} holds no engine`)
  const subject = git(REPOSITORY_ROOT, 'log', '-1', '--format=%s', commit)
  writeFileSync(join(into, EXPORTED), JSON.stringify({ commit, subject }))
  return { root: into, commit, subject, dirty: [] }
}

/** Where a run's exports of commits lie, each removed when its run ends. */
const EXPORTS = join(REPOSITORY_ROOT, '.mesure', 'engine')

/** What a Node bench export holds beside the engine: the scale laws' world, which their page reads
 *  from the engine's tree (`page.ts` `pageModules`). */
const BENCH_PARTS = ['bench/dawn/laws']

/** The scenes' models, whose caches `compile:caches` builds in the checkout and git never holds:
 *  an export's bench scenes read them there, through a link (`benchEngine`). */
const SCENE_MODELS = join('tests', 'fixtures', 'scenes')

/**
 * Removes the exports under `dir` (`EXPORTS`), folders and archives, of runs whose process is gone
 * (`alive`, `processAlive`): a run killed outright — SIGKILL, as a bound kills its group — runs no
 * exit handler and leaves its export, which the next run sweeps. A live process keeps its folder
 * whatever its command line says — a run started from a wrapper, or from `bench/dawn` itself —; a
 * pid another process took since keeps a dead folder a while, which costs disk alone. A folder is
 * named by its run's pid (`<pid>-<ref>`); a recursive removal takes the scenes' link away without
 * following it. Returns the names removed.
 */
export function sweepExports(dir = EXPORTS, alive: (pid: number) => boolean = processAlive) {
  if (!existsSync(dir)) return []
  const swept: string[] = []
  for (const name of readdirSync(dir)) {
    const pid = Number(/^(\d+)-/.exec(name)?.[1])
    if (!pid || pid === process.pid || alive(pid)) continue
    rmSync(join(dir, name), { recursive: true, force: true })
    swept.push(name)
  }
  return swept
}

/**
 * The engine `--engine` names: an existing directory is a checkout, or an export a run made before
 * (`engineRoot`, refused dirty unless `dirtyOk`); anything else a commit of this repository,
 * exported under `EXPORTS` in a folder of this process and `ref`, removed when the process exits
 * — a failure or a catchable signal included; one killed outright is swept by the next run
 * (`sweepExports`). With a commit, `--dirty` (`dirty`) is refused: no file of a commit is changed.
 * The export's bench scenes read their models' caches in this checkout.
 */
export function benchEngine(
  choice: string | undefined,
  { dirty, dirtyOk }: { dirty: boolean; dirtyOk: boolean },
): EngineRoot {
  if (choice === undefined || isDirectory(choice)) return engineRoot(choice, dirty || dirtyOk)
  if (dirty) throw new Error(`BENCH_ENGINE: --dirty is a checkout's, not the commit ${choice}'s`)
  if (!/^[\w./~^-]+$/.test(choice))
    throw new Error(`BENCH_ENGINE: --engine ${choice}: no checkout nor commit`)
  const swept = sweepExports()
  if (swept.length)
    console.error(
      `[bench] swept ${swept.length} exports of runs that are gone: ${swept.join(', ')}`,
    )
  const into = join(EXPORTS, `${process.pid}-${choice.replace(/[^\w.-]/g, '-')}`)
  const models = join(into, SCENE_MODELS)
  // A recursive removal takes the scenes' link away, never what it points at.
  const remove = () => rmSync(into, { recursive: true, force: true })
  process.once('exit', remove)
  try {
    const engine = commitEngine(choice, into, BENCH_PARTS)
    const own = join(REPOSITORY_ROOT, SCENE_MODELS)
    if (existsSync(own)) {
      mkdirSync(join(models, '..'), { recursive: true })
      symlinkSync(own, models)
    }
    return engine
  } catch (error) {
    remove()
    throw error
  }
}

/** Whether `path` is a directory there. */
function isDirectory(path: string) {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}
