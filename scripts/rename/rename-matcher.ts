// The map's forms compiled into candidates for `rename-text.ts`: a rename, a term's forms, and the
// matcher that holds each spelling by the first two letters of its spelling.
import { capital } from './rename-article.ts'

/** A rename: the old spelling and the new one. */
export type Form = readonly [from: string, to: string]

/** One term's forms; `only`: the path prefixes it applies to. */
export type Group = { term: string; forms: readonly Form[]; only?: readonly string[] }

export type Kind = 'camel' | 'pascal' | 'screaming' | 'prose' | 'keep'
export type Term = { term: string; only?: readonly string[]; prose?: Form; acronym: boolean }
export type Candidate = {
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

/** What may part two words of a prose form: a dash, an underscore, spaces, or a line's break and
 *  the comment mark that opens the next line. */
export const JOIN = String.raw`([ \t]*[-_][ \t]*|[ \t]*\r?\n[ \t]*(?:\/\/[\/!]?|\*|#+|>)?[ \t]*|[ \t]+)`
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
