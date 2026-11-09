/**
 * THE OPERATIONS OF A FUNCTION'S BODY OF WGSL, counted as written: what `graphCost.ts` sums for
 * each stage of a graph, statically — every branch counted, a loop's body once — as the reference's
 * material stats count the instructions of a compiled shader
 * (`FMaterialStatsUtils::GetRepresentativeInstructionCounts`, `MaterialStatsCommon.cpp`). An
 * operation is an operator (arithmetic, comparison, logic, bits, a compound assignment, a
 * negation), a conversion between scalars (`f32(...)`) or a call: of a built-in function, or of a
 * function of the engine (the colour atlas's read, the noise), whose own body is not counted. A
 * constructor (`vec3f(...)`, an array, a structure), a literal and its sign, a field or a swizzle
 * counts none.
 */

/** The words of WGSL that open a statement with a parenthesis, not a call. */
const KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'loop', 'return', 'else', 'case'])
/** The types whose calls build a value; a structure's, which starts with a capital, is one too. */
const CONSTRUCTOR = /^(?:vec[234][fiuh]?|mat[234]x[234][fh]?|array|[A-Z]\w*)$/
/** The identifiers WGSL writes with template arguments, whose `<…>` are no comparison. */
const TEMPLATED = /\b(array|vec[234]|mat[234]x[234]|ptr|atomic|bitcast|texture_\w+|var)\s*<[^<>]*>/g
/** The tokens of a body: a word, a number, an operator, a mark. */
const TOKEN =
  /[A-Za-z_]\w*|0[xX][\da-fA-F]+[iu]?|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?[fhiu]?|&&|\|\||<<=?|>>=?|[<>!=]=|[-+*/%&|^]=|\+\+|--|->|\S/g
/** The operators: each one an operation. */
const OPERATORS = new Set([
  ...['+', '-', '*', '/', '%', '&', '|', '^', '~', '!', '<', '>', '<=', '>=', '==', '!=', '&&'],
  ...['||', '<<', '>>', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=', '++', '--'],
])
const isWord = (token: string) => /^[A-Za-z_]/.test(token)
const isNumber = (token: string) => /^[\d.]/.test(token)

/** Whether the sign `tokens[at]` is a literal's own: before a number, where no operand ends. */
function signsLiteral(tokens: readonly string[], at: number) {
  const before = tokens[at - 1]
  const ended = before !== undefined && (isWord(before) || isNumber(before) || /[)\]]/.test(before))
  return (tokens[at] === '-' || tokens[at] === '+') && !ended && isNumber(tokens[at + 1] ?? '')
}

/** The operations of `body`, a function's body of WGSL with no comment, and the functions it calls,
 *  once a call (a constructor apart). */
export function operationsOf(body: string) {
  let text = body
  for (let last = ''; last !== text;) [last, text] = [text, text.replace(TEMPLATED, '$1')]
  const tokens = text.match(TOKEN) ?? []
  let operations = 0
  const calls: string[] = []
  tokens.forEach((token, at) => {
    if (OPERATORS.has(token)) operations += signsLiteral(tokens, at) ? 0 : 1
    else if (isWord(token) && tokens[at + 1] === '(' && !KEYWORDS.has(token)) {
      if (CONSTRUCTOR.test(token)) return
      calls.push(token)
      operations++
    }
  })
  return { operations, calls }
}
