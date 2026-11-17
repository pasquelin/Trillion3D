// The paths of `rename-own-names.ts`: where a file goes (the map's folder moves, then every folder
// and file name through the names), and every path a text writes — a relative import, a Markdown
// link, a path from the repository's root, a partial path into a moved folder — written to where
// its target goes, from where its own file goes.
import { posix } from 'node:path'
import { escape, type Form, type Matcher } from './rename-matcher.ts'
import { renameText } from './rename-text.ts'
import type { Regions, Span } from '../check/cited-symbols.ts'

/** Where a path goes; the same path once renamed goes nowhere else. */
export type PathRenamer = (path: string) => string

/** The renamer of the map's `folders` (a path below one moves with it) and `files` (a file
 *  name met anywhere), every other name renamed as a name: a Markdown file's or a dashed one's
 *  in kebab case, a Rust one's or an underscored one's in snake case. Counts per term go to
 *  `terms`. */
export function pathRenamer(
  matcher: Matcher,
  folders: readonly Form[],
  files: readonly Form[],
  excluded: (path: string) => boolean,
  terms: Map<string, number>,
): PathRenamer {
  const moves = [...folders].sort((a, b) => b[0].length - a[0].length)
  const names = new Map(files)
  const memo = new Map<string, string>()
  const segment = (part: string, path: string) => {
    if (!part || part === '.' || part === '..' || part.includes('*')) return part
    const named = names.get(part)
    if (named) return named
    const kebab = part.includes('-') || part.endsWith('.md')
    const style = kebab ? '-' : part.includes('_') || path.endsWith('.rs') ? '_' : undefined
    const renamed = renameText(matcher, part, { file: path, style })
    for (const [term, n] of renamed.terms) terms.set(term, (terms.get(term) ?? 0) + n)
    return renamed.text
  }
  return (path) => {
    if (excluded(path)) return path
    const known = memo.get(path)
    if (known !== undefined) return known
    const move = moves.find(([from]) => path === from || path.startsWith(from + '/'))
    const moved = move ? move[1] + path.slice(move[0].length) : path
    const next = moved
      .split('/')
      .map((part) => segment(part, path))
      .join('/')
    memo.set(path, next)
    return next
  }
}

/** The map's folder moves a name's rename does not give, as their last two folders (`bounce/screen`
 *  -> `bounce/viewProbes`): a partial path into one is rewritten too. */
export function partialMoves(folders: readonly Form[], plain: (path: string) => string): Form[] {
  const tails: Form[] = []
  for (const [from, to] of folders) {
    if (plain(from) === to) continue
    const [a, b] = [from.split('/').slice(-2).join('/'), to.split('/').slice(-2).join('/')]
    if (a.includes('/') && a !== b) tails.push([a, b])
  }
  return tails
}

/** What the paths of one file need: where paths go, the repository's top folders, the partial
 *  moves, the rename of a Markdown anchor, and the paths the map excludes, whose headings stay. */
export type PathContext = {
  rename: PathRenamer
  roots: readonly string[]
  tails: readonly Form[]
  anchor: (suffix: string, file: string) => string
  excluded: (path: string) => boolean
}

/** `spec`, a path relative to `file`'s folder, rewritten for `next`, the file's new path; a link
 *  into an excluded file keeps its anchor, as the file keeps its headings. */
function rewriteSpec(spec: string, file: string, next: string, context: PathContext) {
  const cut = spec.search(/[?#]/)
  const path = cut < 0 ? spec : spec.slice(0, cut)
  if (/^[a-z][\w+.-]*:/i.test(path) || path.startsWith('/')) return spec
  const base = posix.dirname(file)
  const target = path ? posix.normalize(posix.join(base, path)).replace(/\/$/, '') : file
  const raw = cut < 0 ? '' : spec.slice(cut)
  const suffix = context.excluded(target) ? raw : context.anchor(raw, file)
  if (!path) return suffix
  if (target.startsWith('..')) return spec
  const moved = context.rename(target)
  if (moved === target && posix.dirname(next) === base) return path + suffix
  let rewritten = posix.relative(posix.dirname(next), moved) || '.'
  if (path.endsWith('/')) rewritten += '/'
  if (/^\.\.?\//.test(path) && !rewritten.startsWith('.')) rewritten = `./${rewritten}`
  return rewritten + suffix
}

type Edit = { start: number; end: number; text: string }

/** The links of a Markdown text, in its prose: `[a](target)` and `[a]: target`. */
function markdownTargets(text: string, regions: Regions): Span[] {
  const targets: Span[] = []
  const inProse = (at: number) => regions.comments.some(([a, b]) => a <= at && at < b)
  const links = /\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)|^[ \t]*\[[^\]]+\]:[ \t]*(\S+)/dgm
  for (const link of text.matchAll(links)) {
    const span = link.indices![1] ?? link.indices![2]
    if (span && inProse(span[0])) targets.push(span)
  }
  return targets
}

/** The relative paths of `text`: its Markdown links, or its strings that open with `./`, `../`
 *  and hold no interpolation. */
function relativeSpecs(text: string, file: string, regions: Regions): Span[] {
  if (file.endsWith('.md')) return markdownTargets(text, regions)
  return regions.strings.filter(
    ([a, b]) => /^\.\.?\//.test(text.slice(a, a + 3)) && !text.slice(a, b).includes('${'),
  )
}

/** `text`, the content of `file` going to `next`, with its paths rewritten; `frozen`: the spans of
 *  every path it writes, in the new text, which the names leave alone. */
export function rewritePaths(
  text: string,
  file: string,
  next: string,
  regions: Regions,
  context: PathContext,
) {
  const edits: Edit[] = []
  const taken: Span[] = []
  const free = (a: number, b: number) => !taken.some(([x, y]) => x < b && a < y)
  const record = (a: number, b: number, rewritten: string) => {
    taken.push([a, b])
    edits.push({ start: a, end: b, text: rewritten })
  }
  let specs = 0
  for (const [a, b] of relativeSpecs(text, file, regions)) {
    const spec = text.slice(a, b)
    const rewritten = rewriteSpec(spec, file, next, context)
    if (rewritten !== spec) specs++
    record(a, b, rewritten)
  }
  const top = context.roots.join('|')
  const roots = new RegExp(String.raw`(?<![\w.\/@-])(?:${top})\/[\w.\/*@-]*[\w*]`, 'g')
  let repoPaths = 0
  for (const found of text.matchAll(roots)) {
    const [a, b] = [found.index, found.index + found[0].length]
    if (!free(a, b)) continue
    const rewritten = context.rename(found[0])
    if (rewritten !== found[0]) repoPaths++
    record(a, b, rewritten)
  }
  let partial = 0
  for (const [from, to] of context.tails) {
    const tail = new RegExp(String.raw`(?<![\w.-])${escape(from)}(?=\/|[^\w-]|$)`, 'g')
    for (const found of text.matchAll(tail)) {
      const [a, b] = [found.index, found.index + found[0].length]
      if (!free(a, b)) continue
      partial++
      record(a, b, to)
    }
  }
  edits.sort((x, y) => x.start - y.start)
  let out = ''
  let last = 0
  const frozen: Span[] = []
  for (const edit of edits) {
    out += text.slice(last, edit.start)
    frozen.push([out.length, out.length + edit.text.length])
    out += edit.text
    last = edit.end
  }
  return { text: out + text.slice(last), frozen, specs, repoPaths, partial }
}

/** The new anchor of a Markdown link, `#` and all: its words renamed as a heading's slug's. */
export function anchorRenamer(matcher: Matcher) {
  return (suffix: string, file: string) =>
    suffix.startsWith('#') ? renameText(matcher, suffix, { file, style: '-' }).text : suffix
}
