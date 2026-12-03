// The article before a renamed word, which follows the word's new first sound (`a pawn` -> `an
// avatar`), for `rename-text.ts`.
import type { Span } from '../check/cited-symbols.ts'

/** An article at the end of a text, and what parts it from the word after it: spaces, or a line's
 *  break and the comment mark that opens the next line, then the backtick that opens code. */
const ARTICLE = new RegExp(
  String.raw`(an|An|AN|a|A)([ \t]+|[ \t]*\r?\n[ \t]*(?:\/\/[\/!]?|\*|#+|>)?[ \t]*)(\`?)$`,
)
/** How far before a word its article is looked for. */
const ARTICLE_REACH = 80
/** `word` with its first letter in capitals. */
export const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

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
export function articleBefore(
  text: string,
  last: number,
  start: number,
  [from, to]: readonly [from: string, to: string],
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
