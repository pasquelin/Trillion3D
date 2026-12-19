// The compiler a scratch tree serves (`trillion3d-compiler.wasm`): a module only a local setup
// builds (`scripts/build/build-compiler-wasm.ts`), so the engine played may hold none, and the
// built site's may come from another engine. A module is served only where it is the build of the
// engine played: the implementation hash it embeds (`implementationHash`, `--version`) is that of
// the engine's sources, hashed as the compiler's build hashes them (`build.rs`) over the inputs
// the module itself lists (`--build-inputs`). A source the list misses cannot have changed alone:
// a module, a crate or an embedded file comes in through a listed file that names it. Where none
// is, none is served, as the site's own build serves none it does not hold: never one of another
// engine. The page that compiles then gets the engine's named refusal, kept with its console;
// every page plays. The native compiler program the play compiles the page's scene caches with
// (`caches.ts`) is told the engine's own the same way (`nativeCompilerOf`).
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { join, posix } from 'node:path'
import { PHYSICS_LIBRARY, REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { errorText } from '../../../packages/sdk-core/src/runtime/errorText.ts'
import { gitSays } from '../../dawn/page/engineRoot.ts'
import { moduleIdentity, programIdentity } from './compilerIdentity.ts'

/** The compiler's crate, which its inputs are named from, and the physics engine whose commit
 *  enters its hash, both from an engine's root. */
const CRATE = 'packages/asset-compiler-rust'
const JOLT = `${PHYSICS_LIBRARY}/JoltPhysics`

/** An engine's sources as the compiler's build reads them: each file by its path from the engine's
 *  root (null where it has none), the physics engine's commit, and where they are read. */
export interface EngineSources {
  where: string
  read(paths: readonly string[]): (Buffer | null)[]
  jolt: string | null
}

/** Whether `dir` is the root of its own git repository, not a folder inside another. */
function repositoryRoot(dir: string) {
  if (!existsSync(dir)) return false
  const top = gitSays(dir, 'rev-parse', '--show-toplevel')
  return top !== null && realpathSync(top) === realpathSync(dir)
}

/** The blobs of `paths` at `commit` in `repository`, in one `git cat-file --batch`: null for a
 *  path that is none, or no file (a folder, a submodule), whose content is passed over. */
function blobsAt(repository: string, commit: string, paths: readonly string[]) {
  const input = paths.map((path) => `${commit}:${path}\n`).join('')
  const out = execFileSync('git', ['-C', repository, 'cat-file', '--batch'], {
    input,
    maxBuffer: 1 << 30,
    stdio: ['pipe', 'pipe', 'ignore'],
  })
  const blobs: (Buffer | null)[] = []
  let at = 0
  for (let n = 0; n < paths.length; n++) {
    const end = out.indexOf(10, at)
    // `<object> <type> <size>` for an object, `<name asked> missing` (or `ambiguous`) else: the
    // name asked is the path, which may hold spaces, so only the object's form is read.
    const [, type, size] = /^[0-9a-f]+ (\w+) (\d+)$/.exec(out.toString('utf8', at, end)) ?? []
    at = end + 1
    if (size === undefined) {
      blobs.push(null)
      continue
    }
    blobs.push(type === 'blob' ? out.subarray(at, at + Number(size)) : null)
    at += Number(size) + 1
  }
  return blobs
}

/** The physics library `commit` pins in `repository`: its folder and its commit, or null for an
 *  engine whose own tree holds those files, from before they were a submodule's. */
function libraryAt(repository: string, commit: string) {
  const entry = gitSays(repository, 'ls-tree', commit, PHYSICS_LIBRARY) ?? ''
  const pin = /^160000 commit ([0-9a-f]+)/.exec(entry)?.[1]
  return pin === undefined ? null : { folder: join(repository, PHYSICS_LIBRARY), pin }
}

/** The blobs of `paths` at `commit` in `repository`, those of the physics library read in its own
 *  repository at the commit pinned: null where that repository is not checked out. */
function sourcesAt(repository: string, commit: string, paths: readonly string[]) {
  const blobs = blobsAt(repository, commit, paths)
  const library = libraryAt(repository, commit)
  if (!library || !repositoryRoot(library.folder)) return blobs
  const inner = `${PHYSICS_LIBRARY}/`
  const held = paths.flatMap((path, at) => (path.startsWith(inner) ? [at] : []))
  const theirs = blobsAt(
    library.folder,
    library.pin,
    held.map((at) => paths[at]!.slice(inner.length)),
  )
  held.forEach((at, n) => (blobs[at] = theirs[n]!))
  return blobs
}

/** The physics engine's commit that `commit` pins in `repository`, through the physics library. */
function joltAt(repository: string, commit: string) {
  const library = libraryAt(repository, commit)
  if (!library) return gitSays(repository, 'rev-parse', `${commit}:${JOLT}`)
  if (!repositoryRoot(library.folder)) return null
  return gitSays(library.folder, 'rev-parse', `${library.pin}:JoltPhysics`)
}

const fileOrNull = (path: string) => (existsSync(path) ? readFileSync(path) : null)

/**
 * The sources of the engine at `root`, whose commit is `commit`: a repository's own root is read
 * as its files stand, its physics engine's commit that of its checkout (else the one its tree
 * pins); any other folder — an export of a commit, a folder inside a repository — is read in
 * `repository` at `commit`; with no commit, nothing is.
 */
export function engineSources(
  root: string,
  commit: string | null,
  repository = REPOSITORY_ROOT,
): EngineSources {
  if (repositoryRoot(root)) {
    const jolt = join(root, JOLT)
    return {
      where: root,
      read: (paths) => paths.map((path) => fileOrNull(join(root, path))),
      jolt: repositoryRoot(jolt) ? gitSays(jolt, 'rev-parse', 'HEAD') : joltAt(root, 'HEAD'),
    }
  }
  if (commit)
    return {
      where: `${repository} at ${commit}`,
      read: (paths) => sourcesAt(repository, commit, paths),
      jolt: joltAt(repository, commit),
    }
  return {
    where: `${root}, which git cannot read`,
    read: (paths) => paths.map(() => null),
    jolt: null,
  }
}

/** The hash of `inputs`, named from the compiler's crate, in `sources`, as `build.rs` makes it:
 *  each input's name, a zero, its bytes, then the physics engine's commit; or why it cannot. */
function sourcesHash(inputs: readonly string[], sources: EngineSources) {
  const paths = inputs.map((input) => posix.join(CRATE, input))
  const outside = paths.find((path) => path.startsWith('../'))
  if (outside) return { why: `an input lies outside the engine: ${outside}` }
  const blobs = sources.read(paths)
  const missing = paths.find((_, at) => !blobs[at])
  if (missing) return { why: `${sources.where} has no ${missing}` }
  if (!sources.jolt) return { why: `${sources.where} names no commit of ${JOLT}` }
  const digest = createHash('sha256')
  inputs.forEach((input, at) => digest.update(input).update(Buffer.of(0)).update(blobs[at]!))
  return { hash: digest.update(sources.jolt).digest('hex') }
}

/** A compiler module served: its name, where it was taken, and its implementation hash. */
export interface ServedCompiler {
  name: string
  from: string
  hash: string
}

/** A compiler module not served: its name, and why — each candidate's reason, or none held —,
 *  with the command that builds it. */
export interface WithheldCompiler {
  name: string
  withheld: string
}

/** What a runtime says of one compiler module: served, or withheld. */
export type CompilerAnswer = ServedCompiler | WithheldCompiler

/** `answer` in words: where the module served was taken and its hash, or why none is — in
 *  parentheses, its reasons' own `; ` kept inside them. */
export const compilerWords = (answer: CompilerAnswer) =>
  'withheld' in answer
    ? `${answer.name} not served (${answer.withheld})`
    : `${answer.name} ${answer.hash} from ${answer.from}`

/** Of `candidates`, the first `identify` reads as the build of `sources`, with what it read;
 *  else why none is (`WithheldCompiler`). */
async function firstBuildOf<T extends { hash: string; inputs: string[] }>(
  name: string,
  candidates: readonly { from: string; file: string }[],
  sources: EngineSources,
  identify: (file: string) => Promise<T>,
): Promise<({ name: string; from: string; file: string } & T) | WithheldCompiler> {
  const reasons: string[] = []
  for (const { from, file } of candidates.filter(({ file }) => existsSync(file))) {
    const identity = await identify(file).catch((error: unknown) => {
      reasons.push(`${from}'s: it cannot be read as a compiler (${errorText(error)})`)
      return null
    })
    if (!identity) continue
    const ours = sourcesHash(identity.inputs, sources)
    if (ours.hash === identity.hash) return { name, from, file, ...identity }
    reasons.push(`${from}'s (${identity.hash}): ${ours.why ?? `the sources hash to ${ours.hash}`}`)
  }
  const why = reasons.length
    ? reasons.join('; ')
    : `neither ${candidates.map(({ from }) => from).join(' nor ')} holds one`
  return { name, withheld: `no ${name} built from the engine at ${sources.where}: ${why}` }
}

/**
 * Of `candidates` (each a module's file and where it lies), the first that is the build of
 * `sources`, with the bytes checked; none where none is (`WithheldCompiler`), by each candidate's
 * reason — one that cannot be read as a compiler, a build cut short, passed over for the next —,
 * or because none lies anywhere.
 */
export async function compilerOf(
  name: string,
  candidates: readonly { from: string; file: string }[],
  sources: EngineSources,
): Promise<(ServedCompiler & { bytes: Buffer }) | WithheldCompiler> {
  const found = await firstBuildOf(name, candidates, sources, moduleIdentity)
  if ('withheld' in found)
    return {
      name,
      withheld: `${found.withheld}; build it in the engine played (pnpm run build:compiler-wasm)`,
    }
  const { from, hash, bytes } = found
  return { name, from, hash, bytes }
}

/** The native compiler program played: its file, where it was taken, its implementation hash. */
export type NativeCompiler = ServedCompiler & { file: string }

/**
 * Of `candidates` (each a native compiler program's file and where it lies), the first that is the
 * build of `sources` (`--version`, `--build-inputs`, as `compilerOf` reads a module); none where
 * none is, and why, with the command that builds it.
 */
export async function nativeCompilerOf(
  name: string,
  candidates: readonly { from: string; file: string }[],
  sources: EngineSources,
): Promise<NativeCompiler | WithheldCompiler> {
  const found = await firstBuildOf(name, candidates, sources, programIdentity)
  if ('withheld' in found)
    return {
      name,
      withheld:
        `${found.withheld}; build it in a checkout of the engine played ` +
        '(pnpm run build:native)',
    }
  const { from, file, hash } = found
  return { name, from, file, hash }
}
