// What the bench's own code reads of the engine (#1598). The instrument — `bench/dawn/` — imports
// engine modules by path — the ghost mask's projection, the pass labels, the reader's cadence, the
// quality names — and the kit's, from the tree it runs in, never from an exported commit. Every
// such module is found by following the imports (`instrumentReads`); under an engine of another
// commit than that tree, those the tree holds otherwise are named in the run's report, the tree's own
// changes to the instrument too, and a ghost run whose mask would be drawn by other matrices than
// the measured commit's is refused by name (`BENCH_INSTRUMENT_MOVED`).
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { gitSays, type EngineRoot } from './engineRoot.ts'

/** A module's imports of a value by a relative path — `import … from`, `export … from`, a literal
 *  `import()` —; an `import type` loads nothing and is left out. */
const IMPORT =
  /^(?!\s*import\s+type\b).*?(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s*)['"](\.\.?\/[^'"]+)['"]/gm

/** The files of the instrument the ghost mask is made by: its projection and its test. */
const MASK = ['bench/dawn/truth/depthView.ts', 'bench/dawn/ghost/disocclusion.ts']

/** Whether a repository path is one the instrument reads outside itself: the engine, the kit, the
 *  runner's judge (`bench/runner/references/flip.ts`) and the bench's core. */
const outside = (path: string) =>
  ['packages/', 'bench/kit/', 'bench/runner/', 'bench/core/'].some((dir) => path.startsWith(dir))

/** The instrument's own modules under `root`: `bench/dawn/`'s, tests and fixtures left out. */
function instrumentFiles(root: string) {
  const files: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }))
      if (entry.isDirectory()) walk(join(dir, entry.name))
      else if (/\.m?ts$/.test(entry.name) && !/\.(test|fixture)\.m?ts$/.test(entry.name))
        files.push(join(dir, entry.name))
  }
  walk(join(root, 'bench', 'dawn'))
  return files
}

/** Every engine and kit module `entries` reach under `root`, through any number of imports: their
 *  repository paths, sorted. */
export function readsOf(entries: readonly string[], root: string) {
  const seen = new Set<string>(),
    reached = new Set<string>()
  const visit = (file: string) => {
    if (seen.has(file) || !existsSync(file)) return
    seen.add(file)
    const path = relative(root, file)
    if (outside(path)) reached.add(path)
    for (const [, spec] of readFileSync(file, 'utf8').matchAll(IMPORT))
      visit(resolve(dirname(file), spec))
  }
  for (const entry of entries) visit(resolve(root, entry))
  return [...reached].sort()
}

/** The engine and kit modules the whole instrument reads, and those the ghost mask is made by. */
export const instrumentReads = (root = REPOSITORY_ROOT) => ({
  all: readsOf(instrumentFiles(root), root),
  mask: readsOf(MASK, root),
})

/** The lines of a git answer. */
const lines = (out: string | null) => (out ?? '').split('\n').filter(Boolean)

/** The files of `paths` the tree at `root` holds otherwise than `commit`, by their contents' ids —
 *  `commit`'s blobs against the tree's files hashed —, through no index: an export whose git
 *  directory is another checkout's reads as its commit, whatever that checkout's index holds.
 *  `null` where git cannot tell: no repository reaches the tree, or none holds the commit. */
export function differingFrom(
  root: string,
  commit: string,
  paths: readonly string[],
  git: typeof gitSays = gitSays,
) {
  if (!paths.length) return []
  const listed = git(root, 'ls-tree', '-r', commit, '--', ...paths)
  const hashed = git(root, 'hash-object', '--', ...paths)
  if (listed === null || hashed === null) return null
  const held = new Map(
    lines(listed).map((line) => {
      const [meta, path] = line.split('\t')
      return [path, meta.split(' ')[2]] as const
    }),
  )
  const ids = lines(hashed)
  return paths.filter((path, at) => held.get(path) !== ids[at])
}

/**
 * What a run says of the instrument it measures `engine` with, from the tree at `root`: the
 * instrument's reads that this tree holds otherwise than the engine's commit, and the tree's own
 * changes to the instrument; none for an engine read from this very tree. A run held to references
 * (`references`, the commit that drew their depths) whose mask reads a module that commit holds
 * otherwise is refused by name, whichever engine it plays: the mask projects those depths.
 */
export function instrumentLines(
  engine: EngineRoot,
  references: string | null,
  {
    root = REPOSITORY_ROOT,
    git = gitSays,
    given,
  }: { root?: string; git?: typeof gitSays; given?: ReturnType<typeof instrumentReads> } = {},
) {
  const own = resolve(engine.root) === resolve(root)
  if (own && !references) return []
  // Followed only where needed: the walk reads every module it reaches.
  const reads = given ?? instrumentReads(root)
  const moved = references ? differingFrom(root, references, reads.mask, git) : []
  if (moved === null)
    throw new Error(
      `BENCH_INSTRUMENT_MOVED: the ghost mask's modules cannot be compared to the references' commit ${references!.slice(0, 10)}: no repository here holds it`,
    )
  if (moved.length)
    throw new Error(
      `BENCH_INSTRUMENT_MOVED: the ghost mask is made by ${moved.join(', ')} of the bench's tree, which the references' commit ${references!.slice(0, 10)} holds otherwise: run the bench from a tree at it`,
    )
  if (own) return []
  const commit = engine.commit.slice(0, 10)
  const differ = differingFrom(root, engine.commit, reads.all, git)
  if (differ === null)
    return [
      `instrument: ${reads.all.length} engine and kit modules read from the bench's tree ${root}, not compared to ${commit}: no repository here holds it`,
    ]
  // A checkout's own changes to the instrument; a tree exported out of git has none of its own.
  const dirty = existsSync(join(root, '.git'))
    ? lines(git(root, 'status', '--porcelain', '--', 'bench/dawn', 'bench/kit', 'bench/runner'))
    : []
  const said = (files: string[]) =>
    `${files.slice(0, 8).join(', ')}${files.length > 8 ? `, and ${files.length - 8} more` : ''}`
  return [
    `instrument: ${reads.all.length} engine and kit modules read from the bench's tree ${root}, ${
      differ.length
        ? `${differ.length} of them not ${commit}'s (pass labels, timing and names read today's): ${said(differ)}`
        : `each as ${commit} holds it`
    }`,
    ...(dirty.length ? [`instrument: the bench's tree is dirty: ${said(dirty)}`] : []),
  ]
}
