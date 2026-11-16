// Where a text speaks prose and where it holds code, for `rename-own-names.ts`: comments, Markdown
// and sentences in strings are prose (a lone `VSM` there is a paged shadow map, not
// `PAGED_SHADOW`), the backticked words inside them code; and the citations of another engine's
// sources those comments carry — its file names, its classes, its console variables — deleted.
import type { Span } from './rename-text.ts'

/** A text's comments (all of a Markdown file but its fenced code), its prose (comments without
 *  their backticked words, strings holding a space) and its string literals' contents. */
export type Regions = { comments: Span[]; prose: Span[]; strings: Span[] }

/** The parts of `start`..`end` outside backticked words. */
function outsideTicks(text: string, start: number, end: number): Span[] {
  const spans: Span[] = []
  let from = start
  for (const tick of text.slice(start, end).matchAll(/`[^`\n]*`/g)) {
    if (start + tick.index > from) spans.push([from, start + tick.index])
    from = start + tick.index + tick[0].length
  }
  if (from < end) spans.push([from, end])
  return spans
}

/** Where the string opened by the quote at `at` closes: its closing quote, or the line's end for
 *  a quote that is no template (a regular expression's quote left open stops there). */
function stringEnd(text: string, at: number, quote: string) {
  let k = at + 1
  while (k < text.length) {
    const ch = text[k]
    if (ch === '\\') k += 2
    else if (ch === quote || (ch === '\n' && quote !== '`')) return k
    else k++
  }
  return text.length
}

function codeRegions(text: string, quotes: string, comments: boolean): Regions {
  const regions: Regions = { comments: [], prose: [], strings: [] }
  for (let k = 0; k < text.length; k++) {
    const ch = text[k]!
    if (comments && ch === '/' && (text[k + 1] === '/' || text[k + 1] === '*')) {
      const close = text[k + 1] === '/' ? text.indexOf('\n', k) : text.indexOf('*/', k + 2)
      const end = close < 0 ? text.length : text[k + 1] === '/' ? close : close + 2
      regions.comments.push([k, end])
      regions.prose.push(...outsideTicks(text, k, end))
      k = end - 1
    } else if (quotes.includes(ch)) {
      const end = stringEnd(text, k, ch)
      regions.strings.push([k + 1, end])
      if (ch !== '`' && /\s/.test(text.slice(k + 1, end))) regions.prose.push([k + 1, end])
      k = end
    }
  }
  return regions
}

function markdownRegions(text: string): Regions {
  const regions: Regions = { comments: [], prose: [], strings: [] }
  let fenced = false
  let at = 0
  for (const line of text.split('\n')) {
    const end = at + line.length
    if (/^\s*(?:```|~~~)/.test(line)) fenced = !fenced
    else if (!fenced) {
      regions.comments.push([at, end])
      regions.prose.push(...outsideTicks(text, at, end))
    }
    at = end + 1
  }
  return regions
}

/** The regions of `text`, the content of `file`. */
export function regionsOf(text: string, file: string): Regions {
  if (file.endsWith('.md')) return markdownRegions(text)
  if (file.endsWith('.json')) return codeRegions(text, '"', false)
  return codeRegions(text, /\.[cm]?[jt]sx?$/.test(file) ? '\'"`' : '"', true)
}

/** The tree's own names: its files' names and the names its code declares. A backticked name of
 *  ours is no citation. */
export type Known = { basenames: ReadonlySet<string>; declared: ReadonlySet<string> }

/** A declaration's keyword and its name (`enum class EMotionType`, `class JPH_EXPORT Body`). */
const DECLARED =
  /\b(?:class|interface|type|enum(?:\s+class|\s+struct)?|function|const|let|var|struct|fn|trait|mod|namespace)\s+(?:[A-Z]+_EXPORT\s+)?([A-Za-z_]\w*)/g

/** Adds to `into` every name `text` declares. */
export function addDeclared(text: string, into: Set<string>) {
  for (const found of text.matchAll(DECLARED)) into.add(found[1]!)
}

/** A source file of another engine (`ShadowSetup.cpp:3346`), our own C++ files excepted. */
const SOURCE_FILE = /^(?:[\w.-]+\/)*([A-Z]\w*\.(?:cpp|usf|ush|h|hpp|inl))(?::[^`]*)?$/
/** A console variable (`r.Lumen.ScreenProbeGather 0`). */
const CONSOLE = /^r\.[A-Z]\w*(?:\.[\w*]+)*(?:[ \t=].*)?$/
/** A class of its prefixes (`FQuat::Slerp`, `USpringArmComponent`, `TArray<…>`,
 *  `EMaterialDomain`). */
const PREFIXED = /^([FUATE][A-Z][a-z]\w*)(?:<[^>]*>)?(?:::~?\w+)*(?:\(\))?$/
/** A flag of its naming (`bDynamicPageInvalidation`). */
const FLAG = /^b[A-Z][a-z]\w*$/

/** Whether a backticked word cites another engine's source rather than a name of ours. */
export function isCitation(word: string, known: Known) {
  const file = SOURCE_FILE.exec(word)
  if (file) return !known.basenames.has(file[1]!)
  if (CONSOLE.test(word)) return true
  const named = PREFIXED.exec(word)?.[1] ?? (FLAG.test(word) ? word : null)
  return named !== null && !known.declared.has(named)
}

/** A backticked word, and the line numbers a citation may trail (`:12-40`, ` 443, 328`). */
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
