// Whether two engines run one compiler (`trillion3d-compiler.wasm`): a module only a local setup
// builds (`scripts/build/build-compiler-wasm.ts`), so a scratch tree whose engine lacks it takes
// the built site's (`runtime.ts`), built from the site's `.engine` — only where both engines'
// compiler sources are the same, each read as git holds it (its tree's id at a commit).
import { gitSays } from '../../dawn/page/engineRoot.ts'

/** What the compiler is built from: its crate, the crates it reads by path, the physics cook's
 *  C++ (its engine's commit with it), the cargo configuration that sets the C++ flags, and the
 *  build itself (`build-compiler-wasm.ts`, `packages/asset-compiler-rust/Cargo.toml`, `build.rs`). */
const COMPILER_SOURCES = [
  'packages/asset-compiler-rust',
  'packages/page-codec-wasm',
  'packages/geometry-rust',
  'packages/math/rust',
  'packages/physics-jolt-wasm',
  '.cargo/config.toml',
  'scripts/build/build-compiler-wasm.ts',
  'scripts/build/build-wasm.ts',
]

/** An engine as git holds it: the repository at `dir`, at `rev`; a `worktree` is read as its files
 *  stand, a change from `rev` to the compiler's sources included. */
export interface CompilerSide {
  dir: string
  rev: string
  worktree: boolean
}

/** Each compiler source's id in `side` (`none` where it has none), or why git cannot say them. */
function compilerIds({ dir, rev, worktree }: CompilerSide): Map<string, string> | string {
  if (gitSays(dir, 'rev-parse', '--verify', `${rev}^{commit}`) === null)
    return `git cannot read ${rev} in ${dir}`
  if (worktree) {
    const changed = gitSays(dir, 'status', '--porcelain', '--', ...COMPILER_SOURCES)
    if (changed === null) return `git cannot read the files of ${dir}`
    if (changed) return `${dir} has changed compiler sources (${changed.split('\n')[0]!.trim()}…)`
  }
  const id = (path: string) => gitSays(dir, 'rev-parse', `${rev}:${path}`) ?? 'none'
  return new Map(COMPILER_SOURCES.map((path) => [path, id(path)]))
}

/**
 * Why the compiler of `site` (the site's `.engine`) may not be that of `engine`: the sources whose
 * ids differ, or what git cannot say; null where every source is the same.
 */
export function compilerDiffers(site: CompilerSide, engine: CompilerSide): string | null {
  const [ours, theirs] = [compilerIds(site), compilerIds(engine)]
  if (typeof ours === 'string') return ours
  if (typeof theirs === 'string') return theirs
  const differ = COMPILER_SOURCES.filter((path) => ours.get(path) !== theirs.get(path))
  return differ.length ? `their compiler sources differ: ${differ.join(', ')}` : null
}
