// The token-aware replace of `rename-own-names.ts`: the map's forms compiled into candidates,
// tried at the start of every word as the own-names gate splits a text
// (`scripts/check/check-own-names.ts`), the longest first, each matched whole — never inside a word
// (`spawn` keeps its `pawn`), a plural `s` carried. A camel, Pascal or SCREAMING form fits the identifier it stands in; a prose form is
// matched in every case and across `-`, `_`, spaces or a line's break. An article before a renamed
// word follows its new first sound (`a pawn` -> `an avatar`). A word a new name shares with the
// word beside it is written once (`surface cache atlas` -> `surface atlas`).

import type { Span } from '../check/cited-symbols.ts'

/** A rename: the old spelling and the new one. */
export type Form = readonly [from: string, to: string]

/** One term's forms; `only`: the path prefixes it applies to. */
export type Group = { term: string; forms: readonly Form[]; only?: readonly string[] }

/** Where a text stands: its file, and the separator a path segment's words take (`-`, `_`). */
/** `file` the text's path, `next` the one a move gives it: a term's `only` holds at either. */
export type Place = { file: string; next?: string; style?: '-' | '_' }

type Kind = 'camel' | 'pascal' | 'screaming' | 'prose' | 'keep'
type Term = { term: string; only?: readonly string[]; prose?: Form; acronym: boolean }
type Candidate = {
  from: string
  to: string
  kind: Kind
  term: Term
  re: RegExp
  /** A prose form's words, old and new. */
  words: number
  toWords: readonly string[]
}

/** The compiled map: the candidates by the first two letters of their spelling, longest first. */
export type Matcher = { byKey: Map<string, Candidate[]>; terms: readonly Term[] }

/** A word as the gate reads one: an acronym, or a lower-case run after at most one capital. */
const WORD = /[A-Z]+(?![a-z])|[A-Z]?[a-z]+/g
/** What may part two words of a prose form: a dash, an underscore, spaces, or a line's break and
 *  the comment mark that opens the next line. */
const JOIN = String.raw`([ \t]*[-_][ \t]*|[ \t]*\r?\n[ \t]*(?:\/\/[\/!]?|\*|#+|>)?[ \t]*|[ \t]+)`
/** An article at the end of a text, and what parts it from the word after it: spaces, or a line's
 *  break and the comment mark that opens the next line, then the backtick that opens code. */
const ARTICLE = new RegExp(
  String.raw`(an|An|AN|a|A)([ \t]+|[ \t]*\r?\n[ \t]*(?:\/\/[\/!]?|\*|#+|>)?[ \t]*)(\`?)$`,
)
/** How far before a word its article is looked for. */
const ARTICLE_REACH = 80
/** A run this long of base-64 characters is encoded data, whose letters spell nothing. */
const BLOB = /[A-Za-z0-9+/=]/
const BLOB_LENGTH = 100

/** `text` matched literally inside a regular expression. */
export const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')

/** What may follow a spelling ending in `last`: a plural `s`, then no letter that would go on
 *  with the same word. */
function tail(last: string) {
  if (/[a-z]/.test(last)) return '(?<pl>s)?(?![a-z])'
  if (/[A-Z]/.test(last)) return '(?:(?<pl>[sS])(?![A-Za-z0-9])|(?![a-z]|[A-Z](?![a-z])))'
  return '(?![A-Za-z0-9])'
}

const isProse = ([from, to]: Form) => from.includes(' ') || to.includes(' ')
const kindOf = (from: string): Kind =>
  !/[a-z]/.test(from) ? 'screaming' : /^[a-z]/.test(from) ? 'camel' : 'pascal'
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)
/** A word in lower case is capitalised; an acronym or a camel word is kept. */
const capitalLower = (word: string) => (word === word.toLowerCase() ? capital(word) : word)

/** A prose form as written, capitalised, in title case and in capitals. */
function proseVariants(from: string, to: string): Form[] {
  const [f, t] = [from.split(' '), to.split(' ')]
  const first = (words: string[]) => [capitalLower(words[0]!), ...words.slice(1)]
  const all = (words: string[], shape: (word: string) => string) => words.map(shape)
  return [
    [f, t],
    [first(f), first(t)],
    [all(f, capitalLower), all(t, capitalLower)],
    [all(f, (w) => w.toUpperCase()), all(t, (w) => w.toUpperCase())],
  ].map(([a, b]) => [a!.join(' '), b!.join(' ')] as const)
}

function candidate(from: string, to: string, kind: Kind, term: Term): Candidate {
  const words = from.split(' ')
  const body = kind === 'prose' ? words.map(escape).join(JOIN) : escape(from)
  const re = new RegExp(body + tail(from.at(-1)!), 'y')
  return { from, to, kind, term, re, words: words.length, toWords: to.split(' ') }
}

/** The map's groups and kept names compiled; a spelling met twice keeps its first rename. */
export function compileMatcher(groups: readonly Group[], keep: readonly string[] = []): Matcher {
  const seen = new Set<string>()
  const all: { candidate: Candidate; rank: number }[] = []
  const add = (from: string, to: string, kind: Kind, term: Term, rank: number) => {
    if (seen.has(from)) return
    seen.add(from)
    all.push({ candidate: candidate(from, to, kind, term), rank })
  }
  const kept: Term = { term: 'keep', acronym: false }
  for (const name of keep) add(name, name, 'keep', kept, 0)
  const terms: Term[] = []
  for (const group of groups) {
    const prose = group.forms.find(isProse)
    const acronym = !!prose && !/[a-z ]/.test(prose[0])
    const term: Term = { term: group.term, only: group.only, prose, acronym }
    terms.push(term)
    for (const form of group.forms) if (!isProse(form)) add(...form, kindOf(form[0]), term, 1)
    for (const form of group.forms)
      if (isProse(form)) for (const [f, t] of proseVariants(...form)) add(f, t, 'prose', term, 2)
  }
  all.sort((a, b) => b.candidate.from.length - a.candidate.from.length || a.rank - b.rank)
  const byKey = new Map<string, Candidate[]>()
  for (const { candidate } of all) {
    const key = candidate.from.slice(0, 2).toLowerCase()
    byKey.set(key, [...(byKey.get(key) ?? []), candidate])
  }
  return { byKey, terms }
}

/** `word` with the plural `mark` (`s` or `S`) a match carried. */
export function plural(word: string, mark: string | undefined) {
  if (!mark) return word
  const upper = mark === 'S'
  if (/(?:s|x|sh|ch)$/i.test(word)) return word + (upper ? 'ES' : 'es')
  if (/[^aeiou]y$/i.test(word)) return word.slice(0, -1) + (upper ? 'IES' : 'ies')
  return word + mark
}

const pascalOf = (screaming: string) =>
  screaming
    .split('_')
    .map((word) => capital(word.toLowerCase()))
    .join('')

/** The rest of the identifier a match stands in: its characters before and after it. */
function around(text: string, start: number, end: number) {
  let from = start
  let to = end
  while (from > 0 && /[\w$]/.test(text[from - 1]!)) from--
  while (to < text.length && /[\w$]/.test(text[to]!)) to++
  return text.slice(from, start) + text.slice(end, to)
}

/** The letters and digits of `text` from `at` on, read forward (`step` 1) or backward (-1), and
 *  the character past them. */
function runFrom(text: string, at: number, step: 1 | -1) {
  let i = at
  while (i >= 0 && i < text.length && /[A-Za-z0-9]/.test(text[i]!)) i += step
  const word = step > 0 ? text.slice(at, i) : text.slice(i + 1, at + 1)
  return { word, past: text[i] ?? '' }
}

/** A word of a snake or kebab name: lower case, a letter in it. */
const SEGMENT = /^[a-z0-9]*[a-z][a-z0-9]*$/

/** The separator a one-word camel match takes from a snake or kebab name around it, if any. Such a
 *  name is all lower-case words: a match that runs on into a camel name (`1.0-vsmBlend()`), or
 *  follows a minus after a camel name, a member or a number (`depth-vsm.focus`, `clip.z-vsm`), is
 *  code, and keeps its camel form. */
function separatorAround(text: string, start: number, end: number, style: Place['style']) {
  const [before, after] = [text[start - 1] ?? '', text[end] ?? '']
  if ((after === '-' || after === '_') && !/[A-Za-z0-9.]/.test(before)) {
    if (SEGMENT.test(runFrom(text, end + 1, 1).word)) return after
  }
  if ((before === '-' || before === '_') && !/[A-Za-z0-9]/.test(after)) {
    const run = runFrom(text, start - 2, -1)
    if (SEGMENT.test(run.word) && run.past !== '.') return before
  }
  return style ?? ''
}

/** A prose match's new words, parted as the old ones were (one join for all when their counts
 *  differ: a space if any join held one). */
function joinProse(c: Candidate, hit: RegExpExecArray) {
  const joins = hit.slice(1, c.words)
  const one = joins.some((join) => /\s/.test(join!)) || !joins.length ? ' ' : joins[0]!
  const parts = joins.length === c.toWords.length - 1 ? joins : c.toWords.map(() => one)
  return c.toWords.map((word, i) => (i ? parts[i - 1] + word : word)).join('')
}

/** The new spelling of `hit`, a match of `c` ending at `end`, `inProse` in a comment or prose. */
function render(
  c: Candidate,
  hit: RegExpExecArray,
  text: string,
  end: number,
  place: Place,
  inProse: boolean,
) {
  const start = hit.index
  const mark = hit.groups?.pl
  if (c.kind === 'keep') return hit[0]
  if (c.kind === 'prose') return plural(joinProse(c, hit), mark)
  const rest = around(text, start, end)
  const prose = c.term.prose
  if (c.kind === 'screaming') {
    if (/[a-z]/.test(rest)) return plural(pascalOf(c.to), mark)
    if (c.term.acronym && !rest && inProse) return plural(prose![1], mark && 's')
    return plural(c.to, mark)
  }
  if (c.kind === 'camel' && /^[a-z]+$/.test(c.from)) {
    // A Markdown file's name is in kebab case (`own-names-map.json`'s `files`), and so is the name
    // that cites it (`[sdk/sequencer.md]`).
    const separator = text.startsWith('.md', end)
      ? '-'
      : separatorAround(text, start, end, place.style)
    const words = c.to.match(WORD) ?? [c.to]
    if (separator) return plural(words.map((word) => word.toLowerCase()).join(separator), mark)
  }
  if (inProse && !rest && prose && prose[0].toLowerCase() === c.from.toLowerCase())
    return plural(c.kind === 'pascal' ? capital(prose[1]) : prose[1], mark)
  return plural(c.to, mark)
}

/** Whether the match `start`..`end` of `kind` is joined to code even inside a sentence, never a
 *  word of prose: by a dot to a name (`vsm.render`, `lights.vsm`: a member, a label, a key), or, a
 *  lower-case name, by a slash to a path (`shadows/vsm/froxel`). */
function joinedAsCode(text: string, start: number, end: number, kind: Kind) {
  if (text[end] === '.' && /[A-Za-z_$]/.test(text[end + 1] ?? '')) return true
  if (text[start - 1] === '.' && /[\w$]/.test(text[start - 2] ?? '')) return true
  return kind === 'camel' && (text[start - 1] === '/' || text[end] === '/')
}

/** Whether `start`..`end` lies in a long run of base-64 characters. */
function inBlob(text: string, start: number, end: number) {
  while (start > 0 && BLOB.test(text[start - 1]!)) start--
  while (end < text.length && BLOB.test(text[end]!)) end++
  return end - start >= BLOB_LENGTH
}

/** A walk over sorted spans as positions grow: whether a range meets one. */
export function spanWalker(spans: readonly Span[]) {
  let k = 0
  return (start: number, end = start + 1) => {
    while (k < spans.length && spans[k]![1] <= start) k++
    return k < spans.length && spans[k]![0] < end
  }
}

/** Whether `at` lies in one of the sorted `spans`. */
function within(spans: readonly Span[], at: number) {
  let [low, high] = [0, spans.length]
  while (low < high) {
    const middle = (low + high) >> 1
    if (spans[middle]![1] <= at) low = middle + 1
    else high = middle
  }
  return low < spans.length && spans[low]![0] <= at
}

/** Whether `word` opens with a vowel's letter, as the article before it is chosen by. */
const opensWithVowel = (word: string) => /^[^A-Za-z]*[aeiou]/i.test(word)

/** `article` agreeing with a word that opens with a vowel or not (`vowel`), in its case: one in
 *  capitals before a word `after` in capitals, a title's, in capitals (`A CARD:` -> `AN
 *  IMPRINT:`). */
function agreedArticle(article: string, vowel: boolean, after: string) {
  const word = vowel ? 'an' : 'a'
  if (article === article.toLowerCase()) return word
  if (article === 'A' ? /^[A-Z]{2,}\b/.test(after) : article === 'AN') return word.toUpperCase()
  return capital(word)
}

/** The article before the word renamed from `from` to `to` at `start` — none before `last`, where
 *  the text is already written out —, where the rename turns the word's first sound from a
 *  consonant's to a vowel's or back (`a pawn` -> `an avatar`, `an irradiance field` -> `a diffuse
 *  grid`) and the article agreed with the old word: its place, its length and its new spelling.
 *  None else. */
function articleBefore(
  text: string,
  last: number,
  start: number,
  [from, to]: Form,
  prose: readonly Span[],
) {
  const vowel = opensWithVowel(to)
  if (opensWithVowel(from) === vowel) return undefined
  const found = ARTICLE.exec(text.slice(Math.max(last, start - ARTICLE_REACH), start))
  if (!found) return undefined
  const [, article = '', gap = '', tick = ''] = found
  const at = start - tick.length - gap.length - article.length
  if (at > 0 && /[\w$.-]/.test(text[at - 1]!)) return undefined
  if (article.toLowerCase() !== (vowel ? 'a' : 'an')) return undefined
  // Two words of code never stand parted by spaces alone, but a name may end a line above a
  // comment: across a line's break, only an article of prose.
  if (gap.includes('\n') && !within(prose, at)) return undefined
  return { at, length: article.length, spelled: agreedArticle(article, vowel, tick ? '' : to) }
}

/** Whether `place`, where it is or where a move takes it, lies under `prefix`. */
function inScope(place: Place, prefix: string) {
  return place.file.startsWith(prefix) || (place.next?.startsWith(prefix) ?? false)
}

/** The first candidate of `matcher` that matches `text` at `start` in `place`, `inProse` whether
 *  that place is prose, and its hit. */
function matchAt(matcher: Matcher, text: string, start: number, place: Place, inProse: boolean) {
  for (const c of matcher.byKey.get(text.slice(start, start + 2).toLowerCase()) ?? []) {
    if (c.term.only && !c.term.only.some((prefix) => inScope(place, prefix))) continue
    c.re.lastIndex = start
    const hit = c.re.exec(text)
    // Outside prose, words parted by a space or a line's break are two tokens of code (`Material`
    // ending one line, `function` opening the next), never one name: only `-` or `_` join them.
    if (hit && !(c.kind === 'prose' && /\s/.test(hit[0]) && !inProse)) return { c, hit }
  }
  return undefined
}

/** What parts two words of one name: nothing, a `-` or an `_`; in prose, also spaces or a line's
 *  break (`JOIN`). Read after a word (`*_AFTER`) or before one (`*_BEFORE`). */
const GAP_AFTER = { code: /[-_]?/y, prose: new RegExp(String.raw`(?:${JOIN})?`, 'y') }
const GAP_BEFORE = { code: /[-_]?$/, prose: new RegExp(String.raw`(?:${JOIN})?$`) }
/** A word as `WORD` reads one, at a place (`WORD_AT`) or ending a text (`WORD_END`). */
const WORD_AT = new RegExp(WORD.source, 'y')
const WORD_END = /(?:[A-Z]+|[A-Z]?[a-z]+)$/
/** The first word of a name, and what parts it from the next. */
const FIRST_WORD = /^([A-Z]+(?![a-z])|[A-Z]?[a-z]+)[^A-Za-z0-9]*/

/** Whether `word` is `of` again, or its plural. */
function sameWord(of: string, word: string) {
  const [a, b] = [of.toLowerCase(), word.toLowerCase()]
  return b === a || b === `${a}s` || b === `${a}es`
}

/** The word of `text` next after `end`, joined to it as one name is: its place and spelling. */
function wordAfter(text: string, end: number, inProse: boolean) {
  const gap = inProse ? GAP_AFTER.prose : GAP_AFTER.code
  gap.lastIndex = end
  const parted = gap.exec(text)?.[0] ?? ''
  const start = end + parted.length
  WORD_AT.lastIndex = start
  const word = WORD_AT.exec(text)?.[0]
  return word ? { start, end: start + word.length, word } : undefined
}

/** The word `before` ends with, joined to what follows as one name is, and what parts them. */
function wordBefore(before: string, inProse: boolean) {
  const gap = before.match(inProse ? GAP_BEFORE.prose : GAP_BEFORE.code)?.[0] ?? ''
  const word = before.slice(0, before.length - gap.length).match(WORD_END)?.[0]
  return word ? { word, gap } : undefined
}

/** How far before a match the word before it is looked for. */
const WORD_REACH = 80

/** What a rename of a text did: its new text, its count, and the count per term. */
export type Renamed = { text: string; count: number; terms: Map<string, number> }

/** `text` with every name of the map renamed; `prose` the spans read as prose (comments,
 *  Markdown, sentences in strings), `frozen` the spans left as they are. */
export function renameText(
  matcher: Matcher,
  text: string,
  place: Place,
  prose: readonly Span[] = [],
  frozen: readonly Span[] = [],
): Renamed {
  const isFrozen = spanWalker(frozen)
  const isProse = spanWalker(prose)
  const terms = new Map<string, number>()
  const word = new RegExp(WORD.source, 'g')
  let out = ''
  let last = 0
  let count = 0
  for (let found = word.exec(text); found; found = word.exec(text)) {
    const start = found.index
    if (text[start - 1] === '\\' || isFrozen(start)) continue
    const inProse = isProse(start)
    const matched = matchAt(matcher, text, start, place, inProse)
    if (!matched) continue
    const { c, hit } = matched
    const end = start + hit[0].length
    if (isFrozen(start, end) || inBlob(text, start, end)) continue
    const asProse = inProse && !joinedAsCode(text, start, end, c.kind)
    let next = render(c, hit, text, end, place, asProse)
    // Where the text goes on after the match, and the characters before it left out.
    let resume = end
    let cut = 0
    if (next !== hit[0]) {
      // A word the new name ends with that the text goes on with (`surface cache atlas`), or
      // starts with that the text stands after (`screenProbe` then `RadianceCache`), is written
      // once; a word the text already held twice is not the rename's, and stays
      // (`GlobalDistanceFieldField`).
      const after = wordAfter(text, end, inProse)
      const lastWord = next.match(WORD_END)?.[0] ?? ''
      if (
        after &&
        sameWord(lastWord, after.word) &&
        !sameWord(hit[0].match(WORD_END)?.[0] ?? '', after.word) &&
        !isFrozen(after.start, after.end) &&
        !matchAt(matcher, text, after.start, place, inProse)
      ) {
        if (after.word.length > lastWord.length)
          next = plural(next, /[a-z]/.test(after.word) ? 's' : 'S')
        resume = after.end
      }
      const reach = Math.max(last, start - WORD_REACH)
      // The word before, as written: in the new text where a rename ended near it.
      const written = reach > start - WORD_REACH ? out.slice(-WORD_REACH) : ''
      const before = wordBefore(written + text.slice(reach, start), inProse)
      const was = wordBefore(text.slice(Math.max(0, start - WORD_REACH), start), inProse)
      const first = next.match(FIRST_WORD)
      if (
        before &&
        first &&
        before.word.toLowerCase() === first[1]!.toLowerCase() &&
        was?.word.toLowerCase() !== hit[0].match(FIRST_WORD)?.[1]!.toLowerCase() &&
        before.gap.length <= start - last
      ) {
        next = next.slice(first[0].length)
        if (!next) cut = before.gap.length
      }
    }
    // The article before it follows the new word's first sound (`a pawn` -> `an avatar`).
    const article =
      next === hit[0] || cut ? undefined : articleBefore(text, last, start, [hit[0], next], prose)
    if (article) {
      out += text.slice(last, article.at) + article.spelled
      last = article.at + article.length
    }
    out += text.slice(last, start - cut) + next
    last = resume
    word.lastIndex = resume
    if (next !== hit[0]) {
      count++
      terms.set(c.term.term, (terms.get(c.term.term) ?? 0) + 1)
    }
  }
  return { text: out + text.slice(last), count, terms }
}
