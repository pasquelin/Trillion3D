// A TypeScript source read as the shader sweep's reader reads it (`shaderCalls.fixture.ts`): its
// code told from its comments, strings and templates, every character at its place, and the
// arguments and values it writes split at their own depth of brackets.

/** `text` with its comments as spaces and, where `strings`, the characters of its strings and of
 *  its templates as spaces too — a template's line breaks with them, its lines being one
 *  expression's —, a template's backticks and its `${…}` kept. */
function blanked(text: string, strings: boolean) {
  const out = text.split('')
  const blank = (from: number, to: number, string: boolean) => {
    if (string && !strings) return
    for (let at = from; at < to; at++) if (out[at] !== '\n') out[at] = ' '
  }
  const open: string[] = []
  for (let at = 0; at < text.length; at++) {
    const c = text[at]
    if (open.at(-1) === '`') {
      if (c === '$' && text[at + 1] === '{') {
        open.push('}')
        at++
      } else if (c === '`') open.pop()
      else {
        const end = Math.min(text.length, at + (c === '\\' ? 2 : 1))
        if (strings) out.fill(' ', at, end)
        at = end - 1
      }
    } else if (c === '`') open.push('`')
    else if (c === '{' && open.length) open.push('}')
    else if (c === '}' && open.length) open.pop()
    else if (c === "'" || c === '"') {
      let end = at + 1
      while (end < text.length && text[end] !== c && text[end] !== '\n')
        end += text[end] === '\\' ? 2 : 1
      blank(at, end + 1, true)
      at = end
    } else if (c === '/' && (text[at + 1] === '/' || text[at + 1] === '*')) {
      const close = text[at + 1] === '/' ? text.indexOf('\n', at) : text.indexOf('*/', at + 2) + 2
      const end = close < 2 ? text.length : close
      blank(at, end, false)
      at = end - 1
    }
  }
  return out.join('')
}

/** `text`'s code alone: its comments, and the characters of its strings and templates, as spaces;
 *  a template's backticks and its `${…}` kept, so that a template written in place shows. */
export const codeOf = (text: string) => blanked(text, true)

/** `text` as written, its comments as spaces: what an argument or a value of it says. */
export const uncommented = (text: string) => blanked(text, false)

/** The first place from `from` in `code` at which `stop` holds outside the brackets opened after
 *  it, or a bracket opened before it closes; -1 when none. */
function endOf(code: string, from: number, stop: (at: number) => boolean) {
  let depth = 0
  for (let at = from; at < code.length; at++) {
    if (!depth && stop(at)) return at
    const c = code[at]
    if (c === '(' || c === '[' || c === '{') depth++
    else if (c === ')' || c === ']' || c === '}') {
      if (!depth) return at
      depth--
    }
  }
  return -1
}

/** The arguments, as `text` writes them, of the bracket that opens at `open` (`code` its code):
 *  null when it does not close. */
export function argumentsAt(text: string, open: number, code = codeOf(text)) {
  const args: string[] = []
  for (let from = open + 1; ;) {
    const end = endOf(code, from, (at) => code[at] === ',')
    if (end < 0) return null
    args.push(text.slice(from, end).trim())
    if (code[end] !== ',') return args.at(-1) === '' ? args.slice(0, -1) : args
    from = end + 1
  }
}

/** The expression a declaration gives from `from`: up to a `,` or `;` outside brackets, or a line
 *  the next one does not continue. */
export function valueAt(text: string, code: string, from: number) {
  const start = from + Math.max(0, text.slice(from).search(/\S/))
  const end = endOf(
    code,
    start,
    (at) =>
      code[at] === ',' ||
      code[at] === ';' ||
      (code[at] === '\n' && !/^\s*[?:.|&+]/.test(code.slice(at + 1, at + 200))),
  )
  return text.slice(start, end < 0 ? text.length : end).trim()
}

/** A declaration of `name` with a value: `const name =`, `let name: T =`, `, name =`. */
export const declarationOf = (name: string) =>
  new RegExp(String.raw`(?:\b(?:const|let|var)\s+|,\s*)${name}\s*(?::[^=\n]*)?=(?![=>])`, 'g')

/** The parameter names of the function whose `(` is at `open` in `text` (`code` its code). */
export const parametersAt = (text: string, open: number, code = codeOf(text)) =>
  (argumentsAt(text, open, code) ?? []).map(
    (parameter) => parameter.match(/^(?:\.\.\.)?(\w+)/)?.[1] ?? '',
  )

/** What follows a function's parameters when it returns a function: its return type, the arrow,
 *  and the returned function's `(`, last. */
const RETURNS_A_FUNCTION = /^\s*(?::\s*(\w+)\s*)?=>\s*(?:async\s*)?\(/

/** The function that the one whose parameters open at `open` in `code` returns as its value
 *  (`(…) => (…) =>`): where its parameters open, and the name of the return type written. */
export function returnedAt(code: string, open: number) {
  const close = endOf(code, open + 1, () => false)
  const returned = close < 0 ? null : code.slice(close + 1).match(RETURNS_A_FUNCTION)
  if (!returned) return undefined
  const inner = close + returned[0].length,
    after = endOf(code, inner + 1, () => false)
  if (after < 0 || !/^\s*(?::[^=]*?)?=>/.test(code.slice(after + 1))) return undefined
  return { open: inner, type: returned[1] }
}
