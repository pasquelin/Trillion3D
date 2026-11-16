// The WGSL tokens `shaderRun` (`shaderRun.fixture.ts`) translates: numbers, names and operators, the
// blanks and comments skipped, a JavaScript reserved word renamed.
import { commentEnd } from '../../../../math/src/wgsl/comments.ts'

/** A token, or what it skips: blanks, and a comment's opening, line or block, the comment read to
 *  its end by the reader the assembler skips them with (`commentEnd`: a block one nests in WGSL). */
const TOKEN =
  /\s+|\/[/*]|((?:0x[\da-f]+|\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?)[uif]?|[A-Za-z_]\w*|&&|\|\||<=|>=|==|!=|>>|<<|\+\+|--|[-+*/%|&^]=|->|[-+*/%<>=!&|^~(){}[\];,.:@])/giy
const JS_RESERVED = new Set(['in', 'new', 'this', 'class', 'delete', 'typeof', 'void', 'with'])
const NAME = /^\$?[A-Za-z_]\w*$/
/** An assignment's or an initialiser's token: an expression ends there. */
const ASSIGNS = new Set(['=', '+=', '-=', '*=', '/=', '%=', '|=', '&=', '^='])

/** `text`'s tokens, a JavaScript reserved word renamed; `openers` takes the name each template list
 *  found opens after (`templateEnds`). */
function read(text: string, openers?: string[]) {
  const out: string[] = []
  TOKEN.lastIndex = 0
  for (let match; TOKEN.lastIndex < text.length;) {
    if (!(match = TOKEN.exec(text))) throw new Error(`WGSL token at ${text.slice(TOKEN.lastIndex)}`)
    if (match[1]) out.push(JS_RESERVED.has(match[1]) ? `$${match[1]}` : match[1])
    else if (match[0][0] === '/') TOKEN.lastIndex = commentEnd(text, match.index)
  }
  return templateEnds(out, openers)
}

/** `text`'s tokens, a JavaScript reserved word renamed. */
export const tokens = (text: string) => read(text)

/** The name before each `<` … `>` of `text` that WGSL's discovery of template lists reads as one
 *  (`templateEnds`), in the order they close: a type's (`array`, `vec2`), `var`, `bitcast` — or the
 *  left side of a comparison, which the device then takes for a template list and refuses. */
export function templateOpeners(text: string) {
  const openers: string[] = []
  read(text, openers)
  return openers
}

/**
 * `found` with each `>` that closes a template list its own token, as WGSL's discovery of template
 * lists reads them: a `<` after a name may open one, which the first `>` at its depth of brackets
 * closes — the first `>` of a `>=` (`array<f32,2>=…`) or of a `>>` (`ptr<function,array<u32,4>>`)
 * too, the rest standing as `=` or `>` —; a `;`, a brace, a `:`, an assignment, or a bracket closed
 * past it gives the candidate up, and `&&` or `||` those at their depth. A comparison `a>=b` where
 * no candidate waits stays one token.
 */
function templateEnds(found: readonly string[], openers?: string[]) {
  const out: string[] = []
  /** Each `<` that may open a template list, the innermost last: its depth of brackets and the
   *  name before it. */
  const open: (readonly [depth: number, name: string])[] = []
  let depth = 0
  const waits = () => open.length > 0 && open[open.length - 1][0] === depth
  const close = () => openers?.push(open.pop()![1])
  for (const token of found) {
    if ((token === '>' || token === '>=' || token === '>>') && waits()) {
      close()
      out.push('>')
      if (token === '>=') {
        out.push('=')
        open.length = depth = 0
      } else if (token === '>>') {
        if (waits()) close()
        out.push('>')
      }
      continue
    }
    const before = out[out.length - 1] ?? ''
    if (token === '<' && NAME.test(before)) open.push([depth, before])
    else if (token === '(' || token === '[') depth++
    else if (token === ')' || token === ']') {
      while (open.length && open[open.length - 1][0] >= depth) open.pop()
      depth = Math.max(0, depth - 1)
    } else if (
      token === ';' ||
      token === '{' ||
      token === '}' ||
      token === ':' ||
      ASSIGNS.has(token)
    )
      open.length = depth = 0
    else if (token === '&&' || token === '||') while (waits()) open.pop()
    out.push(token)
  }
  return out
}
