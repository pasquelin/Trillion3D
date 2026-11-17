// What `rename-own-names.ts` keeps as it is for the formats caches already cooked hold (`exclude`
// of `own-names-map.json`): a file of `exclude.paths` is neither moved nor edited, and a link into
// one keeps its anchor (`rewriteSpec`); a name such a TypeScript module exports or imports by name
// keeps its spelling in every file, so the files around it still meet it; a key of `exclude.keys`
// keeps its spelling wherever it stands whole as code — one with `in`, only in the files those
// path prefixes name, before or after the run's moves. The Rust crates meet the rest of the tree
// only by strings, which are such keys.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { appendAll } from '../../packages/math/src/sequence/lists.ts'
import { escape, type Matcher } from './rename-matcher.ts'
import { renameText, spanWalker } from './rename-text.ts'
import { regionsOf, type Span } from '../check/cited-symbols.ts'
import type { PathRenamer } from './rename-paths.ts'
import type { KeptKey } from './rename-map.ts'

const EXPORTED =
  /export\s+(?:declare\s+)?(?:abstract\s+)?(?:type|interface|const|function\*?|class|enum|let)\s+([A-Za-z_$][\w$]*)/g
const EXPORT_LIST = /export\s+(?:type\s+)?\{([^}]*)\}/g
const IMPORT_LIST = /import\s+(?:type\s+)?\{([^}]*)\}\s*from/g
const NAME = /^[A-Za-z_$][\w$]*$/

/** The names of a `{ a, type b, c as d }` list, the one `side` of each `as` takes. */
function listed(list: string, side: 'first' | 'last') {
  const names: string[] = []
  for (const part of list.split(',')) {
    const both = part.replace(/^\s*type\s+/, '').split(/\s+as\s+/)
    const name = (side === 'first' ? both[0] : both.at(-1))!.trim()
    if (NAME.test(name)) names.push(name)
  }
  return names
}

/** The names a module exports. */
export function exportedNames(text: string) {
  const names = [...text.matchAll(EXPORTED)].map((found) => found[1]!)
  for (const list of text.matchAll(EXPORT_LIST)) appendAll(names, listed(list[1]!, 'last'))
  return names
}

/** The names a module imports by name, as the module it imports exports them. */
const importedNames = (text: string) =>
  [...text.matchAll(IMPORT_LIST)].flatMap((list) => listed(list[1]!, 'first'))

/** The names the code of `file` exports or imports by name: its comments and strings blanked, so
 *  an `export` a test writes in a string is none. */
function moduleNames(text: string, file: string) {
  const { comments, strings } = regionsOf(text, file)
  const quiet = [...comments, ...strings].sort((a, b) => a[0] - b[0])
  let code = ''
  let last = 0
  for (const [start, end] of quiet) {
    if (start < last) continue
    code += text.slice(last, start) + ' '.repeat(end - start)
    last = end
  }
  code += text.slice(last)
  return [...exportedNames(code), ...importedNames(code)]
}

/** The names the excluded TypeScript `files` of the tree at `root` export or import by name that
 *  `matcher` would rename: kept in every file, so the files around those modules still meet
 *  them. */
export function excludedNames(root: string, files: readonly string[], matcher: Matcher) {
  const names = new Set<string>()
  for (const file of files) {
    if (!/\.[cm]?[jt]s$/.test(file)) continue
    for (const name of moduleNames(readFileSync(join(root, file), 'utf8'), file))
      if (renameText(matcher, name, { file }).text !== name) names.add(name)
  }
  return names
}

/** The names kept in every file, and the spans of a file's text the exclusions keep. */
export type Keeper = {
  everywhere: ReadonlySet<string>
  /** The spans of `text`, the content of `file`, kept: its code's, `prose` (sentences) apart. */
  spans: (file: string, text: string, prose: readonly Span[]) => Span[]
}

/** Keeps `keys` and `names` (those the excluded modules export or import) where they stand as
 *  code — a backticked word, a string, a fenced block — not in a sentence, where `cards` is a word
 *  of ours; `rename` places a scoped key's path prefix where the run moves it, so a second run
 *  keeps the key too. */
export function keeper(
  keys: readonly KeptKey[],
  names: Iterable<string>,
  rename: PathRenamer,
): Keeper {
  const everywhere = new Set(names)
  const scoped: Exclude<KeptKey, string>[] = []
  for (const entry of keys)
    if (typeof entry === 'string') everywhere.add(entry)
    else scoped.push(entry)
  const all = [...everywhere]
  const compiled = new Map<string, RegExp | null>()
  const pattern = (list: readonly string[]) => {
    const id = list.join('\0')
    if (!compiled.has(id)) {
      const sorted = [...list].sort((a, b) => b.length - a.length).map(escape)
      const body = String.raw`(?<![\w$])(?:${sorted.join('|')})(?![\w$])`
      compiled.set(id, sorted.length ? new RegExp(body, 'g') : null)
    }
    return compiled.get(id) ?? null
  }
  const within = (file: string, prefixes: readonly string[]) =>
    prefixes.some((prefix) => file.startsWith(prefix) || file.startsWith(rename(prefix)))
  return {
    everywhere,
    spans(file, text, prose) {
      const own = scoped.filter((entry) => within(file, entry.in)).map((entry) => entry.key)
      const re = pattern(own.length ? [...all, ...own] : all)
      if (!re) return []
      const inProse = spanWalker(prose)
      const spans: Span[] = []
      for (const found of text.matchAll(re)) {
        const end = found.index + found[0].length
        if (!inProse(found.index, end)) spans.push([found.index, end])
      }
      return spans
    },
  }
}
