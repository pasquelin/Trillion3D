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

/** `text`'s tokens, a JavaScript reserved word renamed. */
export function tokens(text: string) {
  const out: string[] = []
  TOKEN.lastIndex = 0
  for (let match; TOKEN.lastIndex < text.length;) {
    if (!(match = TOKEN.exec(text))) throw new Error(`WGSL token at ${text.slice(TOKEN.lastIndex)}`)
    if (match[1]) out.push(JS_RESERVED.has(match[1]) ? `$${match[1]}` : match[1])
    else if (match[0][0] === '/') TOKEN.lastIndex = commentEnd(text, match.index)
  }
  return templateEnds(out)
}

/**
 * `found` with each `>` that closes a template list its own token, as WGSL's discovery of template
 * lists reads them: a `<` after a name may open one, which the first `>` at its depth of brackets
 * closes — the first `>` of a `>=` (`array<f32,2>=…`) or of a `>>` (`ptr<function,array<u32,4>>`)
 * too, the rest standing as `=` or `>` —; a `;`, a brace, a `:`, an assignment, or a bracket closed
 * past it gives the candidate up, and `&&` or `||` those at their depth. A comparison `a>=b` where
 * no candidate waits stays one token.
 */
function templateEnds(found: readonly string[]) {
  const out: string[] = []
  /** The depth of brackets of each `<` that may open a template list, the innermost last. */
  const open: number[] = []
  let depth = 0
  for (const token of found) {
    const closing = open.length > 0 && open[open.length - 1] === depth
    if ((token === '>' || token === '>=' || token === '>>') && closing) {
      open.pop()
      out.push('>')
      if (token === '>=') {
        out.push('=')
        open.length = depth = 0
      } else if (token === '>>') {
        if (open.length && open[open.length - 1] === depth) open.pop()
        out.push('>')
      }
      continue
    }
    if (token === '<' && NAME.test(out[out.length - 1] ?? '')) open.push(depth)
    else if (token === '(' || token === '[') depth++
    else if (token === ')' || token === ']') {
      while (open.length && open[open.length - 1] >= depth) open.pop()
      depth = Math.max(0, depth - 1)
    } else if (
      token === ';' ||
      token === '{' ||
      token === '}' ||
      token === ':' ||
      ASSIGNS.has(token)
    )
      open.length = depth = 0
    else if (token === '&&' || token === '||')
      while (open.length && open[open.length - 1] === depth) open.pop()
    out.push(token)
  }
  return out
}
