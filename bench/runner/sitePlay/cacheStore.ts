// Where a play's compiled caches lie (`caches.ts`): the main checkout's store, shared by every
// worktree, one folder per compiler hash; the native compiler programs that may be the engine
// played's; and the removal, after each play, of the folders of compilers built no more.
import { lstatSync, readdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { git, mainCheckout } from '../../../scripts/git/git-paths.ts'
import { IMPLEMENTATION_HASH, nativeCompilerHashes } from './compilerIdentity.ts'

/** The native compiler's program, from an engine's root. */
const PROGRAM = join('packages', 'asset-compiler-rust', 'target', 'release')

/** The folder every play's compiled caches lie in: the main checkout's `.mesure/`, which every
 *  worktree shares, so a cache is compiled once for every engine with the same compiler and
 *  recipe; an engine whose recipe differs compiles it again in its place. */
export function cacheStore(cwd = REPOSITORY_ROOT) {
  return join(mainCheckout(cwd), '.mesure', 'site-play-caches')
}

/** Where the caches compiled by `compiler` lie under `store`: one folder per compiler hash, laid
 *  out as the site's root is. Not one per engine: the stamp says what made each cache. */
export const compilerStore = (store: string, compiler: { hash: string }) =>
  join(store, compiler.hash)

/**
 * Removes from `store` the folders named by a compiler hash (`compilerStore`,
 * `IMPLEMENTATION_HASH`) no compiler of `candidates` is of any more (`nativeCompilerHashes`),
 * `kept`'s always left, and nothing goes while a compiler could not be asked: every `build:native` of changed sources would otherwise leave a whole set
 * of caches behind. Only a folder of the store named by a hash is removed, its links never
 * followed; anything else in it is left as it is.
 */
export function pruneStore(store: string, kept: string, candidates: readonly { file: string }[]) {
  const stale = readdirSync(store).filter(
    (name) =>
      name !== kept && IMPLEMENTATION_HASH.test(name) && lstatSync(join(store, name)).isDirectory(),
  )
  if (!stale.length) return
  const built = nativeCompilerHashes(candidates)
  if (!built) return
  for (const name of stale)
    if (!built.has(name)) rmSync(join(store, name), { recursive: true, force: true })
}

/** The native compiler programs that may be the engine's at `root`: its own build, then those of
 *  every worktree of this repository. */
export function programCandidates(root: string, name: string, cwd = REPOSITORY_ROOT) {
  const trees = git(cwd, 'worktree', 'list', '--porcelain')
    .split('\n')
    .filter((line) => line.startsWith('worktree '))
    .map((line) => line.slice('worktree '.length))
  return [
    { from: 'the engine played', file: join(root, PROGRAM, name) },
    ...trees
      .filter((tree) => resolve(tree) !== resolve(root))
      .map((tree) => ({ from: `the worktree ${tree}`, file: join(tree, PROGRAM, name) })),
  ]
}
