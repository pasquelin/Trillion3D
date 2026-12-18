// What the own-names check finds in a text, as its tests read it.
import { ownNameHits } from './check-own-names.ts'

/** Each hit of `text` as its line and its term. */
export const found = (text: string) => ownNameHits('a.ts', text).map((hit) => [hit.line, hit.term])
/** The terms of `text`'s hits, in order. */
export const termsOf = (text: string) => ownNameHits('a.ts', text).map((hit) => hit.term)
