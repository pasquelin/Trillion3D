// The hits of `check:own-names`: the shape of a hit, where a hit stands in its text, and the
// citations of another engine's symbols the comments of a file make (`foreignSymbolHits`).
import { isForeignSymbol, regionsOf, type Known } from './cited-symbols.ts'
import { FOREIGN_SYMBOL_TERM } from './own-names-terms.ts'

/** One forbidden term met: where, the term, and the line it stands in (the path for a path). */
export type Hit = { file: string; line: number; term: string; context: string }

/** A term met at a place of a text. */
export type Found = { index: number; term: string }

/** The hits of `text`, the content of `file`, at the places `found`, in order, each with its line
 *  and the line it stands in. */
export function placed(file: string, text: string, found: Found[]): Hit[] {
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

/** A run this long of base-64 characters is encoded data, whose letters spell nothing. */
const BLOB = /[A-Za-z0-9+/=]/
const BLOB_LENGTH = 100
/** A digest and its count, as `census.golden.json` holds them: `"boUE5sny6a8A 314"`. */
const DIGEST = /"[\w-]{12} \d+"/y

/** Whether the word at `start`..`end` lies in encoded data: a long run of base-64 characters, or a digest. */
export function encoded(text: string, start: number, end: number) {
  DIGEST.lastIndex = text.lastIndexOf('"', start)
  if (DIGEST.test(text) && end < DIGEST.lastIndex) return true
  while (start > 0 && BLOB.test(text[start - 1]!)) start--
  while (end < text.length && BLOB.test(text[end]!)) end++
  return end - start >= BLOB_LENGTH
}
