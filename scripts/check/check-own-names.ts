// `pnpm run check:own-names`: the engine speaks its own words. A name another engine's maker
// coined — its products, its console variables, the names of its systems — or "the reference"
// written for that engine makes our code read as a copy of it; the universal words of 3D stay ours
// (`own-names-terms.ts` lists both). The gate reads:
// - every tracked or new file's and folder's path, a folder once, on line 0;
// - the content of packages/, scripts/, tests/, bench/ and docs/ (TypeScript, WGSL, Rust, C++,
//   Markdown, JSON), a term's words met in any case and inside identifiers — camel, snake or
//   kebab (`screenProbeView`, `VSM_PAGE`, `surface-cache`) —, or across a line's break in prose;
// - the initials that engine gives two of its systems, opening a name of code (`hvView`,
//   `TV_SH_WGSL`: `INITIALS`);
// - the world's setting families and keys (`settings:<family>`) and the module names (`modules`);
// - the backticked words of comments and docs, never of code, that cite a symbol of another
//   engine's sources (`foreign symbol`, `cited-symbols.ts`): one of its source files, a class of
//   its prefixes, a flag of its naming, or a name of camel words our code neither declares nor
//   uses, the type libraries' and `LIBRARY_NAMES` aside; also a `.usf` or `.ush` file name, and a
//   bare line number (`:877`, `(:76, :81)`) that follows no file name.
// Today's names are counted per file and term in `check-own-names-baseline.json`, a ratchet that
// falls to empty with the rename: a count above it fails, a file it lacks included; one below it
// passes and asks for the baseline to be lowered. A place that must name a product is in
// `ALLOWED`, with why. `--record` writes today's counts; `--list` prints every hit.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readJson, REPOSITORY_ROOT, repositoryFiles } from '../git/repository-files.ts'
import { appendAll } from '../../packages/math/src/sequence/lists.ts'
import {
  ALLOWED,
  CONSOLE_TERM,
  CONSOLE_VARIABLE,
  FOREIGN_SYMBOL_TERM,
  INITIALS,
  LIBRARY_NAMES,
  TERMS,
  type Allowed,
  type Term,
} from './own-names-terms.ts'
import { isForeignSymbol, knownNames, regionsOf, type Known } from './cited-symbols.ts'

/** A word of an identifier or of prose: an acronym, or a lower-case run after one capital. */
const WORD = /[A-Z]+(?![a-z])|[A-Z]?[a-z]+/g
/** What may part two words of one term: nothing (camel), `_`, `-`, spaces, or a line's break and
 *  the comment mark that opens the next line. */
const JOINS = /^(?:[ _-]?|\s+|\s*\n\s*(?:\/\/[/!]?|\*|#+|>)\s*)$/
/** A run this long of base-64 characters is encoded data, whose letters spell nothing. */
const BLOB = /[A-Za-z0-9+/=]/
const BLOB_LENGTH = 100

/** Each term's spellings by their first word, the longest first. */
const OPENERS = new Map<string, { term: Term; words: readonly string[] }[]>()
for (const term of TERMS)
  for (const words of term.spellings) {
    const keys = words.length === 1 && term.plural ? [words[0]!, `${words[0]}s`] : [words[0]!]
    for (const key of keys) OPENERS.set(key, [...(OPENERS.get(key) ?? []), { term, words }])
  }
for (const openers of OPENERS.values()) openers.sort((a, b) => b.words.length - a.words.length)

/** One forbidden term met: where, the term, and the line it stands in (the path for a path). */
type Hit = { file: string; line: number; term: string; context: string }

/** A term met at a place of a text. */
type Found = { index: number; term: string }

const sameWord = (spelt: string, word: string, plural = false) =>
  spelt === word || (plural && spelt === `${word}s`)

/** Whether the word at `start`..`end` sits in an identifier: glued to a letter, a digit, `_`
 *  or `-`. */
const glued = (text: string, start: number, end: number) =>
  /[\w-]/.test(text[start - 1] ?? '') || /[\w-]/.test(text[end] ?? '')

/** Whether the one word at `start`..`end` is glued, as in a name of code, to a letter, a digit or
 *  `_`. */
const inCode = (text: string, start: number, end: number) =>
  /\w/.test(text[start - 1] ?? '') || /\w/.test(text[end] ?? '')

/** Whether the word at `start`..`end` lies in a long run of base-64 characters. */
function inBlob(text: string, start: number, end: number) {
  while (start > 0 && BLOB.test(text[start - 1]!)) start--
  while (end < text.length && BLOB.test(text[end]!)) end++
  return end - start >= BLOB_LENGTH
}

/** The term whose words open at the word `first`, and where it ends, or null. */
function termAt(
  text: string,
  first: RegExpExecArray,
  next: (from: number) => RegExpExecArray | null,
) {
  const openers = OPENERS.get(first[0].toLowerCase())
  // A letter after a backslash is an escape (`\ue000`, `\n`), not a word.
  if (!openers || text[first.index - 1] === '\\') return null
  for (const { term, words } of openers) {
    let end = first.index + first[0].length
    let k = 1
    // Whether every join is a name's: nothing (camel) or `_` (snake).
    let named = true
    for (; k < words.length; k++) {
      const following = next(end)
      if (!following) break
      const join = text.slice(end, following.index)
      if (!JOINS.test(join)) break
      const last = k === words.length - 1
      if (!sameWord(following[0].toLowerCase(), words[k]!, last && term.plural)) break
      named &&= join === '' || join === '_'
      end = following.index + following[0].length
    }
    if (k < words.length) continue
    if (term.proper && first[0] === first[0].toLowerCase() && !glued(text, first.index, end))
      continue
    if (term.identifier && !(words.length > 1 ? named : inCode(text, first.index, end))) continue
    const after = term.notBefore && next(end)
    if (after && JOINS.test(text.slice(end, after.index)))
      if (term.notBefore!.has(after[0].toLowerCase())) continue
    if (inBlob(text, first.index, end)) continue
    return { name: term.name, end }
  }
  return null
}

/** Every forbidden term of `text`, the content of `file`, in order, each with its line. */
export function ownNameHits(file: string, text: string): Hit[] {
  const found: Found[] = []
  const word = new RegExp(WORD.source, 'g')
  const next = (from: number) => {
    word.lastIndex = from
    return word.exec(text)
  }
  for (let token = next(0); token;) {
    const term = termAt(text, token, next)
    if (term) found.push({ index: token.index, term: term.name })
    token = next(term ? term.end : token.index + token[0].length)
  }
  for (const match of text.matchAll(CONSOLE_VARIABLE))
    found.push({ index: match.index, term: CONSOLE_TERM })
  for (const { name, pattern } of INITIALS)
    for (const match of text.matchAll(pattern))
      if (!inBlob(text, match.index, match.index + match[0].length))
        found.push({ index: match.index, term: name })
  return placed(file, text, found)
}

/** A backticked word. */
const TICKED = /`([^`\n]+)`/g

/** A shader file of another engine met in prose, ticked or not (`Composite.usf`, `Common.ush:233`):
 *  our shaders are `.wgsl`. */
const SHADER_FILE = /[A-Za-z][\w-]*\.us[fh]\b(?::\d+(?:-\d+)?)?/g
/** A line citation that follows no file name of ours: a lone number ticked (`:877`) or opening
 *  a parenthesis or a list item (`(:76, :81)`). `file.ts:12` has a name before its colon, so is no
 *  match. */
const BARE_LINE = /`:\d+(?:-\d+)?`|[(,] ?:\d{2,5}(?:-\d+)?\b/g
/** What comes before a lone number that is another line of our file: the file and its line, then
 *  lone lines, each parted by a comma (`preparePages.ts:62`, `:67`). */
const OUR_LINE_BEFORE =
  /\.\w+:\d+(?:-\d+)?`?(?:, ?`?:\d+(?:-\d+)?`?)*, ?`?$|\.\w+:\d+(?:-\d+)?`?,?$/

/** The symbols of another engine the comments of `text`, the content of `file`, cite in backticks,
 *  `known` the tree's own names (`knownNames`), in order, each with its line. */
export function foreignSymbolHits(file: string, text: string, known: Known): Hit[] {
  const found: Found[] = []
  const { comments, prose } = regionsOf(text, file)
  for (const [start, end] of comments) {
    const comment = text.slice(start, end)
    for (const tick of comment.matchAll(TICKED))
      if (isForeignSymbol(tick[1]!, known))
        found.push({ index: start + tick.index, term: FOREIGN_SYMBOL_TERM })
    for (const match of comment.matchAll(BARE_LINE)) {
      const lineStart = comment.lastIndexOf('\n', match.index) + 1
      if (!OUR_LINE_BEFORE.test(comment.slice(lineStart, match.index + 1)))
        found.push({ index: start + match.index, term: FOREIGN_SYMBOL_TERM })
    }
  }
  for (const [start, end] of prose)
    for (const match of text.slice(start, end).matchAll(SHADER_FILE))
      found.push({ index: start + match.index, term: FOREIGN_SYMBOL_TERM })
  return placed(file, text, found)
}

/** The hits of `text`, the content of `file`, at the places `found`, in order, each with its line
 *  and the line it stands in. */
function placed(file: string, text: string, found: Found[]): Hit[] {
  found.sort((a, b) => a.index - b.index)
  let line = 1
  let counted = 0
  return found.map(({ index, term }) => {
    line += text.slice(counted, index).split('\n').length - 1
    counted = index
    const end = text.indexOf('\n', index)
    const context = text.slice(text.lastIndexOf('\n', index - 1) + 1, end === -1 ? undefined : end)
    return { file, line, term, context: context.trim().slice(0, 160) }
  })
}

/** The forbidden terms of each folder's name, a folder once, and of each file's, on line 0. */
export function pathHits(files: readonly string[]): Hit[] {
  const seen = new Set<string>()
  const hits: Hit[] = []
  for (const file of files) {
    const parts = file.split('/')
    for (let depth = 1; depth <= parts.length; depth++) {
      const path = parts.slice(0, depth).join('/')
      if (seen.has(path)) continue
      seen.add(path)
      for (const hit of ownNameHits(path, parts[depth - 1]!))
        hits.push({ ...hit, line: 0, context: path })
    }
  }
  return hits
}

/** The forbidden terms of the public names: each setting family's name and keys, each
 *  module's. */
export function surfaceHits(
  families: Record<string, { rules: object }>,
  modules: readonly { name: string }[],
): Hit[] {
  const named = (unit: string, name: string) =>
    ownNameHits(unit, name).map((hit) => ({ ...hit, line: 0 }))
  const hits: Hit[] = []
  for (const [family, { rules }] of Object.entries(families))
    for (const name of [family, ...Object.keys(rules)])
      appendAll(hits, named(`settings:${family}`, name))
  for (const { name } of modules) appendAll(hits, named('modules', name))
  return hits
}

/** `hits` without the allowed ones, and the entries of `allowed` that allow none: a guard moved
 *  or gone takes its entry with it. */
export function allow(hits: readonly Hit[], allowed: readonly Allowed[] = ALLOWED) {
  const used = new Set<Allowed>()
  const kept = hits.filter((hit) => {
    const entry = allowed.find(
      (place) => place.file === hit.file && (!place.line || place.line.test(hit.context)),
    )
    if (entry) used.add(entry)
    return !entry
  })
  return { kept, unused: allowed.filter((entry) => !used.has(entry)) }
}

/** Hits counted per file and term, both in name order. */
type Counts = Record<string, Record<string, number>>

const byName = <T>(record: Record<string, T>) =>
  Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)))

export function countsOf(hits: readonly Hit[]): Counts {
  const counts: Counts = {}
  for (const { file, term } of hits) {
    const terms = (counts[file] ??= {})
    terms[term] = (terms[term] ?? 0) + 1
  }
  const sorted = Object.entries(counts).map(([file, terms]) => [file, byName(terms)] as const)
  return byName(Object.fromEntries(sorted))
}

/** A file's count of a term against the baseline's, which stands at zero where it names none. */
type Change = { file: string; term: string; count: number; allowed: number }

/** The counts above the baseline, a new file's included, and the ones below it. */
export function ratchet(baseline: Counts, counts: Counts) {
  const risen: Change[] = []
  const fallen: Change[] = []
  for (const file of new Set([...Object.keys(baseline), ...Object.keys(counts)]))
    for (const term of Object.keys({ ...baseline[file], ...counts[file] })) {
      const count = counts[file]?.[term] ?? 0
      const allowed = baseline[file]?.[term] ?? 0
      if (count > allowed) risen.push({ file, term, count, allowed })
      else if (count < allowed) fallen.push({ file, term, count, allowed })
    }
  return { risen, fallen }
}

const BASELINE = 'scripts/check/check-own-names-baseline.json'
/** The gate's own files, which spell every term to refuse it. */
const SELF = new Set([
  'scripts/check/check-own-names.ts',
  'scripts/check/check-own-names.test.ts',
  'scripts/check/own-names-terms.ts',
  'scripts/check/cited-symbols.ts',
  BASELINE,
])
const CONTENT_ROOT = /^(?:packages|scripts|tests|bench|docs)\//
const CONTENT_TYPE = /\.(?:[cm]?ts|wgsl|rs|cpp|cc|hpp|h|md|json)$/
/** Third-party sources, kept as their authors published them. */
const VENDORED = /^packages\/asset-compiler-rust\/vendor\//

/** Every forbidden term of the repository: its paths, its contents, its public names. */
async function repositoryHits(): Promise<Hit[]> {
  const files = repositoryFiles()
  if (!files) throw new Error('Not a Git repository.')
  const hits = pathHits(files)
  const texts = new Map<string, string>()
  for (const file of files) {
    if (!CONTENT_ROOT.test(file) || !CONTENT_TYPE.test(file)) continue
    if (VENDORED.test(file) || SELF.has(file)) continue
    const text = readFileSync(join(REPOSITORY_ROOT, file), 'utf8')
    if (!text.includes('\0')) texts.set(file, text)
  }
  const known = knownNames(REPOSITORY_ROOT, files, texts, LIBRARY_NAMES)
  for (const [file, text] of texts) {
    appendAll(hits, ownNameHits(file, text))
    appendAll(hits, foreignSymbolHits(file, text, known))
  }
  const families = await import('../../packages/sdk-core/src/runtime/settingFamilies.ts')
  const table = await import('../../packages/sdk-core/src/modules/table.ts')
  appendAll(hits, surfaceHits(families.SETTING_FAMILIES, table.ENGINE_MODULES))
  return hits
}

async function main() {
  const { kept, unused } = allow(await repositoryHits())
  const counts = countsOf(kept)
  const path = join(REPOSITORY_ROOT, BASELINE)
  if (process.argv.includes('--record')) {
    writeFileSync(path, `${JSON.stringify(counts, null, 2)}\n`)
    console.log(`${kept.length} names in ${Object.keys(counts).length} places: ${BASELINE}.`)
    return
  }
  if (process.argv.includes('--list'))
    for (const hit of kept) console.log(`${hit.file}:${hit.line}: ${hit.term}: ${hit.context}`)
  if (!existsSync(path)) throw new Error(`No ${BASELINE}: record it with \`--record\`.`)
  const { risen, fallen } = ratchet(readJson(path) as Counts, counts)
  for (const { file, term, count, allowed } of risen) {
    console.error(`${file}: \`${term}\` ${count} times, ${allowed} allowed:`)
    for (const hit of kept)
      if (hit.file === file && hit.term === term)
        console.error(`  ${hit.file}:${hit.line}: ${hit.term}: ${hit.context}`)
  }
  if (risen.length)
    console.error(
      "Name it in the engine's own words; a place that must name a product goes in `ALLOWED` (scripts/check/own-names-terms.ts), with why.",
    )
  for (const { file } of unused)
    console.error(`${file}: in \`ALLOWED\`, it allows no name any more: take its entry out.`)
  if (risen.length || unused.length) process.exitCode = 1
  else if (fallen.length)
    console.log(
      `${fallen.length} counts fell below ${BASELINE}: lower it with \`node scripts/check/check-own-names.ts --record\` and commit it.`,
    )
  else console.log('No new name of another engine.')
}

if (import.meta.main) await main()
