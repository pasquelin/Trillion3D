// `pnpm run check:own-names`: the engine speaks its own words. A name another engine's maker
// coined — its products, its console variables, the names of its systems —, "the reference"
// written for that engine, or another product named in comparison (an engine, a physics library, a
// scene library) makes our code read as a copy of it; the universal words of 3D stay ours
// (`own-names-terms.ts` lists both). The gate reads:
// - every tracked or new file's and folder's path, a folder once, on line 0;
// - the content of packages/, scripts/, tests/, bench/ and docs/ (TypeScript, WGSL, Rust, C++,
//   Markdown, JSON), a term's words met in any case and inside identifiers — camel, snake or
//   kebab (`screenProbeView`, `VSM_PAGE`, `surface-cache`) —, or across a line's break in prose;
// - the initials that engine gives two of its systems, opening a name of code (`hvView`,
//   `TV_SH_WGSL`: `INITIALS`);
// - the other products a word cannot spell (`PhysX`, `three.js`, `Babylon.js`: `OTHER_PRODUCTS`);
// - the names its code gave its collision words, spelt as it spells them or as constants
//   (`worldStatic`, `OBJECT_TYPES`: `FOREIGN_CODE_NAMES`);
// - the world's setting families and keys (`settings:<family>`) and the module names (`modules`);
// - the backticked words of comments and docs, never of code, that cite a symbol of another
//   engine's sources (`foreign symbol`, `cited-symbols.ts`): one of its source files, a class of
//   its prefixes, a flag of its naming, or a name of camel words our code neither declares nor
//   uses, the type libraries' and `LIBRARY_NAMES` aside; also a `.usf` or `.ush` file name, and a
//   bare line number (`:877`, `(:76, :81)`) that follows no file name.
// Today's names are counted per file and term in `check-own-names-baseline.json`, a ratchet that
// falls to empty with the rename: a count above it fails, a file it lacks included; one below it
// passes and asks for the baseline to be lowered. A place that must name a product is in
// `ALLOWED` (`own-names-allowed.ts`), with why. `--record` writes today's counts; `--list` prints
// every hit.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readJson, REPOSITORY_ROOT, repositoryFiles } from '../git/repository-files.ts'
import { appendAll } from '../../packages/math/src/sequence/lists.ts'
import {
  CONSOLE_TERM,
  CONSOLE_VARIABLE,
  FOREIGN_CODE_NAMES,
  INITIALS,
  LIBRARY_NAMES,
  OTHER_PRODUCTS,
  TERMS,
  type Term,
} from './own-names-terms.ts'
import { ALLOWED, allow } from './own-names-allowed.ts'
import { knownNames } from './cited-symbols.ts'
import { foreignSymbolHits, placed, undigested, type Found, type Hit } from './own-names-hits.ts'
import { countsOf, ratchet, type Counts } from './own-names-ratchet.ts'

/** A word of an identifier or of prose: an acronym, or a small-letter run after at most one
 *  capital, of any script with case, each letter with the marks written apart after it (`reçue`,
 *  `ŞEKİL` one word each). A letter without case (Arabic, Han, Hangul) parts words, as a space. */
const WORD = /(?:\p{Lu}\p{M}*)+(?![\p{Ll}\p{M}])|(?:\p{Lu}\p{M}*)?(?:\p{Ll}\p{M}*)+/gu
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

const sameWord = (spelt: string, word: string, plural = false) =>
  spelt === word || (plural && spelt === `${word}s`)

/** What glues a word to a name: a letter of a script with case (before the word, with its marks),
 *  a digit or `_`. A letter without case does not: it parts words for `WORD` too. */
const NAME_GLUE = String.raw`\w\p{Lu}\p{Ll}`
/** Whether the word at `start`..`end` touches one of `glue`'s characters on either side. */
function gluer(glue: string) {
  const before = new RegExp(`(?<=[${glue}]\\p{M}*)`, 'uy')
  const after = new RegExp(`[${glue}]`, 'uy')
  return (text: string, start: number, end: number) => {
    before.lastIndex = start
    after.lastIndex = end
    return before.test(text) || after.test(text)
  }
}
/** Whether the word at `start`..`end` sits in an identifier: glued to `NAME_GLUE` or `-`. */
const glued = gluer(`${NAME_GLUE}-`)
/** Whether the one word at `start`..`end` is glued, as in a name of code, to `NAME_GLUE`. */
const inCode = gluer(NAME_GLUE)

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

/** A name of camel words as a constant: `physicsBody` is `PHYSICS_BODY`. */
const constantOf = (name: string) => name.replace(/(?<=[a-z])(?=[A-Z])/g, '_').toUpperCase()

/** Each name of `FOREIGN_CODE_NAMES` by its spellings, its plural's too: in camel case, then as a
 *  constant. */
const CODE_NAMES = new Map<string, string>()
for (const { name, plural } of FOREIGN_CODE_NAMES)
  for (const spelt of [name, constantOf(name)]) {
    CODE_NAMES.set(spelt, name)
    if (plural) CODE_NAMES.set(spelt === name ? `${spelt}s` : `${spelt}S`, name)
  }
/** The spellings of `CODE_NAMES` that `camel` says (in camel case, else as a constant), the longest
 *  first, as one alternation. */
const spellings = (camel: boolean) =>
  [...CODE_NAMES.keys()]
    .filter((spelt) => /[a-z]/.test(spelt) === camel)
    .sort((a, b) => b.length - a.length)
    .join('|')
/** One of `CODE_NAMES`: a camel one glued to no letter, digit, `_` or `$` before it nor a small
 *  letter after it; a constant glued to no capital or digit on either side. A letter is any
 *  script's with case, marks included, as `WORD` reads one. Each side's assertions are written once
 *  around its alternation, tested once a position, not once a name. */
const CODE_NAME = new RegExp(
  `(?<![${NAME_GLUE}$]\\p{M}*)(?:${spellings(true)})(?![\\p{Ll}\\p{M}])|` +
    `(?<![\\p{Lu}0-9]\\p{M}*)(?:${spellings(false)})(?![\\p{Lu}\\p{M}0-9])`,
  'gu',
)

/** The terms counted by their pattern, built once for every call of `ownNameHits`. */
const PATTERN_TERMS = [...INITIALS, ...OTHER_PRODUCTS]

/** Every forbidden term of `text`, the content of `file`, in order, each with its line. */
export function ownNameHits(file: string, text: string): Hit[] {
  const found: Found[] = []
  // `WORD` itself: `next` sets its start before each read, and this scan runs to its end unbroken.
  const next = (from: number) => {
    WORD.lastIndex = from
    return WORD.exec(text)
  }
  for (let token = next(0); token;) {
    const term = termAt(text, token, next)
    if (term) found.push({ index: token.index, term: term.name })
    token = next(term ? term.end : token.index + token[0].length)
  }
  for (const match of text.matchAll(CONSOLE_VARIABLE))
    found.push({ index: match.index, term: CONSOLE_TERM })
  for (const { name, pattern } of PATTERN_TERMS)
    for (const match of text.matchAll(pattern))
      if (!inBlob(text, match.index, match.index + match[0].length))
        found.push({ index: match.index, term: name })
  for (const match of text.matchAll(CODE_NAME))
    if (!inBlob(text, match.index, match.index + match[0].length))
      found.push({ index: match.index, term: CODE_NAMES.get(match[0])! })
  return placed(file, text, found)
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

const BASELINE = 'scripts/check/check-own-names-baseline.json'
/** The gate's own files, which spell every term to refuse it. */
const SELF = new Set([
  'scripts/check/check-own-names.ts',
  'scripts/check/check-own-names.test.ts',
  'scripts/check/check-own-names-letters.test.ts',
  'scripts/check/own-names-allowed.ts',
  'scripts/check/own-names-allowed.test.ts',
  'scripts/check/own-names-hits.ts',
  'scripts/check/own-names-hits.test.ts',
  'scripts/check/own-names-terms.ts',
  'scripts/check/cited-symbols.ts',
  BASELINE,
])
const CONTENT_ROOT = /^(?:packages|scripts|tests|bench|docs)\//
const CONTENT_TYPE = /\.(?:[cm]?ts|wgsl|rs|cpp|cc|hpp|h|md|json)$/
/** Third-party sources, kept as published, and a test's recorded hashes, whose random letters spell any initials. */
const UNREAD = /^packages\/asset-compiler-rust\/vendor\/|\.golden\.json$/
/** Whether the gate reads the words of `file`. */
export const readsContent = (file: string) =>
  CONTENT_ROOT.test(file) && CONTENT_TYPE.test(file) && !UNREAD.test(file) && !SELF.has(file)

/** Every forbidden term of the repository: its paths, its contents, its public names. */
async function repositoryHits(): Promise<Hit[]> {
  const files = repositoryFiles()
  if (!files) throw new Error('Not a Git repository.')
  const hits = pathHits(files)
  const texts = new Map<string, string>()
  for (const file of files) {
    if (!readsContent(file)) continue
    const text = readFileSync(join(REPOSITORY_ROOT, file), 'utf8')
    if (!text.includes('\0')) texts.set(file, undigested(file, text))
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
  const { kept, unused } = allow(await repositoryHits(), ALLOWED)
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
      "Name it in the engine's own words; a place that must name a product goes in `ALLOWED` (scripts/check/own-names-allowed.ts), with why.",
    )
  for (const entry of unused)
    console.error(
      `${'file' in entry ? entry.file : `${entry.under}…`}: in \`ALLOWED\`, it allows no name any more: take its entry out.`,
    )
  if (risen.length || unused.length) process.exitCode = 1
  else if (fallen.length)
    console.log(
      `${fallen.length} counts fell below ${BASELINE}: lower it with \`node scripts/check/check-own-names.ts --record\` and commit it.`,
    )
  else console.log('No new name of another engine.')
}

if (import.meta.main) await main()
