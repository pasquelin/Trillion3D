// The citations of another engine's sources a comment carries — its file names, its classes, its
// console variables (`../check/cited-symbols.ts`) — deleted for `rename-own-names.ts`, with the
// brackets and the commas they leave.
import { isCitation, type Known, type Span } from '../check/cited-symbols.ts'

/** A backticked word, and the line numbers a citation may trail: a colon and a line or a range, or
 *  numbers after a space, parted by commas. */
const TICKED =
  /`([^`\n]+)`(?::\d+(?:[-–]\d+)?|[ \t]+\d+(?:[-–]\d+)?(?:,[ \t]*\d+(?:[-–]\d+)?)*(?![\w.]))?/g

/** A line whose citations were marked `\0`, put back in order: brackets that held only them go,
 *  and the commas and spaces they leave. */
function tidy(line: string) {
  return line
    .replace(/[ \t]*\((?:[\s,;]|\0)*\)/g, (inside) => (inside.includes('\0') ? '' : inside))
    .replace(/(?:[ \t]*[,;]?[ \t]*\0)+/g, '')
    .replace(/\(\s*[,;]\s*/g, '(')
    .replace(/^(\s*(?:\/\/[/!]?|\*|#+|>|-)?\s*)[,;]\s*/, '$1')
    .replace(/(\S)[ \t]{2,}/g, '$1 ')
    .replace(/[ \t]+([,.;:)])/g, '$1')
    .replace(/[ \t]+$/, '')
}

/** `comment` without its citations, and how many it had. */
export function withoutCitations(comment: string, known: Known) {
  let count = 0
  const marked = comment.replace(TICKED, (whole, word: string) =>
    isCitation(word, known) ? (count++, '\0') : whole,
  )
  if (!count) return { text: comment, count }
  const lines = marked.split('\n').map((line) => (line.includes('\0') ? tidy(line) : line))
  return { text: lines.join('\n'), count }
}

/** `text` with the citations of its `comments` deleted, a comment meeting `frozen` kept. */
export function deleteCitations(
  text: string,
  comments: readonly Span[],
  known: Known,
  frozen: readonly Span[],
) {
  let out = ''
  let last = 0
  let count = 0
  for (const [start, end] of comments) {
    if (frozen.some(([a, b]) => a < end && start < b)) continue
    const cleaned = withoutCitations(text.slice(start, end), known)
    if (!cleaned.count) continue
    out += text.slice(last, start) + cleaned.text
    last = end
    count += cleaned.count
  }
  return { text: out + text.slice(last), count }
}
