// The comment a rule entry carries, mirrored from its meaning (`rule-meanings.ts`): the meaning's
// first sentence, what the rule takes where it bounds the value, and its default as the
// `@defaultValue` tag the API reference reads — never written by hand.
import {
  settingTakes,
  type SettingRule,
} from '../../packages/sdk-core/src/contracts/settingRules.ts'

/** The width a comment line is wrapped at, the formatter's. */
const WIDTH = 100

/** The first sentence of `meaning`: up to the first full stop followed by a capital or a figure,
 *  or all of it. */
export function firstSentence(meaning: string): string {
  const text = meaning.replace(/\s+/g, ' ').trim()
  const end = /[.!?](?=\s+[A-Z0-9`'"(])/.exec(text)
  const sentence = end ? text.slice(0, end.index + 1) : text
  return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`
}

/** `value` as the default tag writes it, a JSON literal: a number or a switch as itself, a name in
 *  double quotes, a vector in brackets. */
export function defaultText(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(defaultText).join(', ')}]`
  return String(value)
}

/** What `rule` takes, where its kind leaves more than its type says: a number's bounds — none for
 *  one any finite number passes —, a choice's names. */
export function takesText(rule: SettingRule): string | null {
  if (rule.kind === 'flag' || rule.kind === 'text') return null
  if ((rule.kind === 'int' || rule.kind === 'float') && !rule.takes) {
    const [low, high] = rule.range
    const whole = rule.kind === 'int' ? 'a whole number' : 'a number'
    const unbounded = (end: number) => Math.abs(end) >= Number.MAX_SAFE_INTEGER
    if (unbounded(low) && unbounded(high)) return null
    if (unbounded(high)) return `${whole} of at least ${low}`
    if (unbounded(low)) return `${whole} of at most ${high}`
  }
  return settingTakes(rule)
}

/** The text of the comment of a rule whose meaning is `meaning`. */
export function commentText(meaning: string, rule: SettingRule): string {
  const takes = takesText(rule)
  const sentence = firstSentence(meaning).replaceAll('*/', '*\\/')
  return `${sentence}${takes ? ` Takes ${takes}.` : ''} @defaultValue ${defaultText(rule.default)}`
}

/** The sentences of a rule the kit publishes as several fields — an option and the running
 *  handle's member —, each `{ at: 'file:line', description }`: the one declared in `file`, the
 *  rule's own, where exactly one is, else every distinct one; an empty comment says nothing. */
export function declaredSentences(
  fields: readonly { readonly at: string; readonly description: string }[],
  file: string,
): string[] {
  const said = fields.filter(({ description }) => description)
  const own = said.filter(({ at }) => at.startsWith(`${file}:`))
  return [...new Set((own.length === 1 ? own : said).map(({ description }) => description))]
}

/** An `@unpublished` tag of a table, the reason no schema of the kit publishes some of its rules:
 *  `field, field: reason` for those fields, or a reason alone for every rule of the table. */
export function unpublishedOf(text: string): { fields: string[] | null; reason: string } {
  const said = text.replace(/\s+/g, ' ').trim()
  const named = /^([A-Za-z_$][\w$]*(?:\s*,\s*[A-Za-z_$][\w$]*)*)\s*:\s*(\S.*)$/.exec(said)
  return named
    ? { fields: named[1]!.split(/\s*,\s*/), reason: named[2]! }
    : { fields: null, reason: said }
}

/** `text` as a block comment at `indent`: one line where it fits, else wrapped at the width, the
 *  lines after the first led by ` *  `. */
export function commentLines(text: string, indent: string): string[] {
  const one = `${indent}/** ${text} */`
  if (one.length <= WIDTH) return [one]
  const words = text.split(' ')
  const lines: string[] = []
  let line = `${indent}/**`
  words.forEach((word, i) => {
    const room = i === words.length - 1 ? WIDTH - 3 : WIDTH
    if (line.trimEnd().length > indent.length + 3 && line.length + 1 + word.length > room) {
      lines.push(line)
      line = `${indent} * `
    }
    line = `${line} ${word}`
  })
  lines.push(`${line} */`)
  return lines
}

/** A comment to put at `at` — the start of its entry's line, or the entry itself where siblings
 *  share its line —, in place of the block comment `[from, to)` above it, if any. */
export interface CommentEdit {
  readonly at: number
  readonly replaces: readonly [number, number] | null
  readonly text: string
}

/** The edit that puts the comment `comment` on the entry starting at `start` of `text`: on the
 *  lines above it where it starts its line, else on lines of its own before it. */
export function commentEdit(text: string, start: number, comment: string): CommentEdit {
  const lineStart = text.lastIndexOf('\n', start - 1) + 1
  const before = text.slice(lineStart, start)
  if (/^[ \t]*$/.test(before)) {
    const lines = commentLines(comment, before)
    return { at: lineStart, replaces: commentAbove(text, lineStart), text: `${lines.join('\n')}\n` }
  }
  const indent = `${/^[ \t]*/.exec(before)![0]}  `
  return {
    at: start,
    replaces: null,
    text: `\n${commentLines(comment, indent).join('\n')}\n${indent}`,
  }
}

/** `text` with each edit's comment put above its entry. */
export function withComments(text: string, edits: readonly CommentEdit[]): string {
  let out = text
  for (const edit of [...edits].sort((a, b) => b.at - a.at))
    out = edit.replaces
      ? `${out.slice(0, edit.replaces[0])}${edit.text}${out.slice(edit.replaces[1])}`
      : `${out.slice(0, edit.at)}${edit.text}${out.slice(edit.at)}`
  return out
}

/** The block comment that ends right above the line starting at `lineStart` — only spaces between
 *  — as `[its line's start, lineStart)`, or `null`. */
export function commentAbove(text: string, lineStart: number): [number, number] | null {
  const before = text.slice(0, lineStart)
  const end = /\*\/[ \t]*\n$/.exec(before)
  if (!end) return null
  const open = before.lastIndexOf('/**', end.index)
  if (open < 0 || before.slice(open, end.index).includes('*/')) return null
  const start = before.lastIndexOf('\n', open) + 1
  return /^[ \t]*$/.test(before.slice(start, open)) ? [start, lineStart] : null
}
