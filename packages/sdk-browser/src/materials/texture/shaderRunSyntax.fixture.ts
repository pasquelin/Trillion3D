// What the translator (`shaderRunTranslator.fixture.ts`) knows of WGSL's syntax before any program:
// the swizzles, the binary operators' precedence, the template brackets' depth, the prefix operators.
import { kindOf, type Type } from './shaderRunTypes.fixture.ts'

export const SWIZZLE = /^(?:[xyzw]{1,4}|[rgba]{1,4})$/
/** Each binary operator's precedence, the loosest first. */
export const BINARY: Record<string, number> = Object.fromEntries(
  ['||', '&&', '|', '^', '&', '== !=', '< > <= >=', '<< >>', '+ -', '* / %'].flatMap((ops, i) =>
    ops.split(' ').map((op) => [op, i + 1]),
  ),
)
export const DEPTH: Record<string, number> = { '<': 1, '>': -1, '>>': -2 }

/** An expression's JavaScript and its WGSL type ('' unknown). */
export interface Expression {
  readonly js: string
  readonly type: Type
}

/** The operators named by the kind of their result (`ExpressionTranslator.binary`). */
const ARITHMETIC = new Set(['+', '-', '*', '/', '%', '>>'])
/** The suffix of `op` of a result of `type`: `u`, `i`, `a` (an abstract integer, no 32-bit word),
 *  `f` (an `f32` or an abstract float), `h` (an `f16`) — no float right shift —, or none where the
 *  operator is no arithmetic one or the type unknown. */
export function suffixOf(op: string, type: Type) {
  const kind = ARITHMETIC.has(op) ? kindOf(type) : ''
  if (kind === 'u') return 'u'
  if (kind === 'i') return 'i'
  if (kind === 'AI') return 'a'
  if (op === '>>') return ''
  if (kind === 'h') return 'h'
  return kind === 'f' || kind === 'AF' ? 'f' : ''
}

/** The prefix operators that keep their operand's type, each as the JavaScript of its operand's,
 *  of type `type`, its arithmetic named by that type (`suffixOf`): `-` flips a float's sign, a
 *  zero's too — WGSL's negation of 0.0 is −0.0, where `0 - x` gives 0, and a kernel may write the
 *  sign of a zero (a field's voxel on a face, inside) —, an integer has no −0; `~` flips a word's
 *  bits, an abstract integer's as a signed integer's. */
export const PREFIX: Record<string, (value: string, type: Type) => string> = {
  '-': (value, type) => {
    const kind = kindOf(type)
    return kind === 'f' || kind === 'h' || kind === 'AF'
      ? `$b("*${suffixOf('*', type)}",-1,${value})`
      : `$b("-${suffixOf('-', type)}",0,${value})`
  },
  '!': (value) => `(!${value})`,
  // An abstract integer's complement is a signed one's, −1 − x: its bits are no 32 of a word.
  '~': (value, type) =>
    kindOf(type) === 'AI'
      ? `$b("-${suffixOf('-', type)}",-1,${value})`
      : `$b("^",${value},0xffffffff)`,
}
