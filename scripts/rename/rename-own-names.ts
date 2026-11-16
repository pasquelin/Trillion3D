// `node scripts/rename/rename-own-names.ts [--dry-run] [--root <dir>] [--map <file>]
// [--list <what>] [--no-gate] [--allow-dirty]`: the one pass that gives the engine its own names,
// driven by `own-names-map.json` and a scan of the tree it runs in (`--root`, else the current
// folder's repository), so any tree, renamed in part or not at all, comes out the same. Its steps:
// 1. every file whose path the map renames goes there with `git mv` (an untracked one is moved);
// 2. every name of the map is renamed, token by token, in TypeScript, WGSL, Rust, C++, Markdown and
//    JSON, the citations of another engine's sources deleted from the comments;
// 3. every relative import, link and repository path a move broke is written to the new place.
// `--dry-run` prints what each step would change, with counts, and changes nothing; a second run
// changes nothing. The own-names gate's files are never touched, nor the lines its `ALLOWED` keeps,
// nor what the map's `exclude` keeps for the formats caches already cooked hold (`rename-kept.ts`).
// A run writes `public-delta.md` beside this script: every public name, old -> new, for the site
// and the editor. `--list <what>` prints one part in full: moves, names, paths, citations, unmatched,
// collisions, kept, public, residue (the names the gate would still count).
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { compileMatcher, renameText, type Form, type Group, type Matcher, type Span } from './rename-text.ts'
import { addDeclared, deleteCitations, regionsOf, type Known } from './rename-regions.ts'
import { excludedNames, keeper, type Keeper } from './rename-kept.ts'
import {
  anchorRenamer,
  partialMoves,
  pathRenamer,
  rewritePaths,
  type PathContext,
  type PathRenamer,
} from './rename-paths.ts'
import {
  importFrom,
  loadMap,
  NEVER,
  type Allowed,
  type Edit,
  type Plan,
  type PublicName,
  type RenameMap,
} from './rename-map.ts'
import { printPlan, publicDelta, writeDelta } from './rename-report.ts'

const git = (root: string, ...args: string[]) =>
  execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 30 })

/** The tree's files, tracked or new; folders, submodules and links left out. */
function listFiles(root: string) {
  const tracked = git(root, 'ls-files', '-z').split('\0').filter(Boolean)
  const fresh = git(root, 'ls-files', '-z', '--others', '--exclude-standard').split('\0')
  const isFile = (file: string) => {
    const path = join(root, file)
    return existsSync(path) && lstatSync(path).isFile()
  }
  const files = [...new Set([...tracked, ...fresh.filter(Boolean)])].filter(isFile).sort()
  return { files, tracked: new Set(tracked) }
}

/** The map's public names as groups, first, so a public rename wins over a term's. */
const publicGroups = (names: readonly PublicName[]): Group[] =>
  names.map(({ kind, from, to }) => ({ term: `public ${kind} ${from}`, forms: [[from, to]] }))

/** The moves of the tree's files, and the ones refused: two files to one place, or a place a file
 *  already holds (the old and the new name both present, as after a merge). */
function planMoves(files: readonly string[], rename: PathRenamer) {
  const into = new Map<string, string[]>()
  for (const file of files) {
    const to = rename(file)
    if (to !== file) into.set(to, [...(into.get(to) ?? []), file])
  }
  const present = new Set(files)
  const moves: Form[] = []
  const blocked: string[] = []
  for (const [to, from] of into) {
    if (from.length > 1) blocked.push(`${from.join(', ')} -> ${to}: one place for ${from.length}`)
    else if (present.has(to)) blocked.push(`${from[0]} -> ${to}: the place is taken`)
    else moves.push([from[0]!, to])
  }
  return { moves, blocked }
}

/** Every line of `text` an `ALLOWED` entry keeps (all of it for an entry naming no line). */
function allowedSpans(
  allowed: readonly Allowed[],
  file: string,
  rename: PathRenamer,
  text: string,
): Span[] {
  const spans: Span[] = []
  for (const entry of allowed) {
    if (entry.file !== file && rename(entry.file) !== file) continue
    if (!entry.line) return [[0, text.length]]
    let at = 0
    for (const line of text.split('\n')) {
      if (entry.line.test(line)) spans.push([at, at + line.length])
      at += line.length + 1
    }
  }
  return spans
}

/** What every file's steps need: the names, the tree's own names, the gate's allowed lines, the
 *  paths, the names and keys kept for the cooked formats. */
export type Context = {
  matcher: Matcher
  known: Known
  allowed: readonly Allowed[]
  paths: PathContext
  keep: Keeper
}

/** `text`, the content of `file` going to `next`, through the steps: citations, paths, names. */
export function transformFile(context: Context, text: string, file: string, next: string): Edit {
  const { matcher, known, allowed, paths, keep } = context
  const kept = allowedSpans(allowed, file, paths.rename, text)
  const cited = deleteCitations(text, regionsOf(text, file).comments, known, kept)
  const moved = rewritePaths(cited.text, file, next, regionsOf(cited.text, file), paths)
  const prose = regionsOf(moved.text, file).prose
  const frozen = [
    ...moved.frozen,
    ...allowedSpans(allowed, file, paths.rename, moved.text),
    ...keep.spans(file, moved.text, prose),
  ]
  frozen.sort((a, b) => a[0] - b[0])
  const named = renameText(matcher, moved.text, { file }, prose, frozen)
  return {
    from: file,
    to: next,
    text: named.text,
    citations: cited.count,
    specs: moved.specs,
    repoPaths: moved.repoPaths,
    partial: moved.partial,
    names: named.count,
    terms: named.terms,
  }
}

const isContent = (map: RenameMap, file: string) =>
  map.contentTypes.some((type) => file.endsWith(type)) &&
  map.contentRoots.some((root) => (root.endsWith('/') ? file.startsWith(root) : file === root))

/** The map's entries this tree gives nothing to rename: a term no text or path holds, a folder or a
 *  file name absent. */
function unmatchedEntries(
  map: RenameMap,
  files: readonly string[],
  { terms, matcher }: Pick<Plan, 'terms' | 'matcher'>,
) {
  const unmatched: string[] = []
  for (const { term } of matcher.terms) if (!terms.get(term)) unmatched.push(`name: ${term}`)
  for (const [from] of map.folders)
    if (!files.some((file) => file.startsWith(from + '/'))) unmatched.push(`folder: ${from}`)
  const names = new Set(files.map((file) => posix.basename(file)))
  for (const [from] of map.files) if (!names.has(from)) unmatched.push(`file: ${from}`)
  return unmatched
}

/** The content files' texts, and the tree's own names: what its code declares, and the names of
 *  its files, its submodules' included (a backticked `SpringPart.h` of the physics library is no
 *  citation). */
function readTexts(root: string, files: readonly string[], wanted: (file: string) => boolean) {
  const texts = new Map<string, string>()
  const declared = new Set<string>()
  for (const file of files) {
    if (!wanted(file)) continue
    const text = readFileSync(join(root, file), 'utf8')
    if (text.includes('\0')) continue
    texts.set(file, text)
    if (!file.endsWith('.md') && !file.endsWith('.json')) addDeclared(text, declared)
  }
  let nested: string[] = []
  try {
    nested = git(root, 'ls-files', '-z', '--recurse-submodules').split('\0')
  } catch {
    // A git without submodule listing: the tree's own names suffice.
  }
  const own = new Set(files)
  for (const file of nested)
    if (!own.has(file) && /\.(?:h|hpp)$/.test(file) && existsSync(join(root, file)))
      addDeclared(readFileSync(join(root, file), 'utf8'), declared)
  const basenames = new Set([...files, ...nested].map((file) => posix.basename(file)))
  return { texts, known: { basenames, declared } satisfies Known }
}

/** What the run would do in the tree at `root`, nothing changed yet. */
export async function planRename(root: string, map: RenameMap): Promise<Plan> {
  const matcher = compileMatcher([...publicGroups(map.public), ...map.identifiers], map.keep)
  const excluded = (path: string) =>
    NEVER.includes(path) ||
    map.exclude.paths.some((prefix) => path === prefix || path.startsWith(prefix))
  const folders = map.folders.filter(([from]) => !excluded(from))
  const terms = new Map<string, number>()
  const rename = pathRenamer(matcher, folders, map.files, excluded, terms)
  const plain = pathRenamer(matcher, [], map.files, excluded, new Map())
  const { files, tracked } = listFiles(root)
  const { moves, blocked } = planMoves(files, rename)
  const gateTerms = await importFrom(root, 'scripts/check/own-names-terms.ts')
  const allowed = (gateTerms?.ALLOWED ?? []) as Allowed[]
  const { texts, known } = readTexts(root, files, (file) => isContent(map, file) && !excluded(file))
  const roots = map.contentRoots.filter((r) => r.endsWith('/')).map((r) => r.slice(0, -1))
  const tails = partialMoves(folders, plain)
  const anchor = anchorRenamer(matcher)
  const paths: PathContext = { rename, roots, tails, anchor, excluded }
  const untouched = files.filter((file) => isContent(map, file) && excluded(file))
  const quiet = pathRenamer(matcher, folders, map.files, excluded, new Map())
  const keep = keeper(map.exclude.keys, excludedNames(root, untouched, matcher), quiet)
  const context: Context = { matcher, known, allowed, paths, keep }
  const to = new Map(moves)
  const edits: Edit[] = []
  const repeat: string[] = []
  for (const [file, text] of texts) {
    const next = to.get(file) ?? file
    const edit = transformFile(context, text, file, next)
    for (const [term, n] of edit.terms) terms.set(term, (terms.get(term) ?? 0) + n)
    if (edit.text !== text || next !== file) edits.push(edit)
    if (transformFile(context, edit.text, next, next).text !== edit.text) repeat.push(next)
  }
  for (const [, next] of moves) if (rename(next) !== next) repeat.push(`${next} (its path)`)
  const unmatched = unmatchedEntries(map, files, { terms, matcher })
  const plan = { root, map, matcher, rename, files, tracked, texts, moves, blocked, edits, terms }
  return { ...plan, unmatched, repeat, allowed, kept: keep.everywhere }
}

/** Removes the folders the moves emptied, up to the root. */
function removeEmptied(root: string, moves: readonly Form[]) {
  const folders = [...new Set(moves.map(([from]) => posix.dirname(from)))]
  folders.sort((a, b) => b.length - a.length)
  const empty = (folder: string) =>
    folder !== '.' && existsSync(join(root, folder)) && !readdirSync(join(root, folder)).length
  for (let folder of folders)
    while (empty(folder)) {
      rmdirSync(join(root, folder))
      folder = posix.dirname(folder)
    }
}

/** Carries `plan` out: the moves, then the new contents in the new places. */
export function applyPlan(plan: Plan) {
  for (const [from, to] of plan.moves) {
    mkdirSync(dirname(join(plan.root, to)), { recursive: true })
    if (plan.tracked.has(from)) git(plan.root, 'mv', '--', from, to)
    else renameSync(join(plan.root, from), join(plan.root, to))
  }
  for (const edit of plan.edits)
    if (edit.text !== plan.texts.get(edit.from)) writeFileSync(join(plan.root, edit.to), edit.text)
  removeEmptied(plan.root, plan.moves)
}

/** The repository holding `folder`. */
export const repositoryOf = (folder: string) => git(folder, 'rev-parse', '--show-toplevel').trim()

const valueOf = (args: readonly string[], flag: string) => {
  const at = args.indexOf(flag)
  return at < 0 ? undefined : args[at + 1]
}

async function main() {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const root = repositoryOf(valueOf(args, '--root') ?? process.cwd())
  const map = loadMap(valueOf(args, '--map') ?? join(import.meta.dirname, 'own-names-map.json'))
  if (!dryRun && !args.includes('--allow-dirty') && git(root, 'status', '--porcelain').trim())
    throw new Error(`${root} has uncommitted changes: commit them, or pass --allow-dirty.`)
  const plan = await planRename(root, map)
  const delta = await publicDelta(plan)
  const gate = !args.includes('--no-gate')
  await printPlan(plan, delta, { dryRun, list: valueOf(args, '--list'), gate })
  if (dryRun) return
  if (plan.repeat.length) {
    process.exitCode = 1
    console.error('A second pass would change these again, so nothing is applied: mend the map.')
    return
  }
  applyPlan(plan)
  console.log(`Applied. Public names: ${writeDelta(plan.root, delta)}.`)
}

if (import.meta.main) await main()
