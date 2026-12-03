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

/** The prefix operators that keep their operand's type, each as the JavaScript of its operand's,
 *  of type `type`: `-` flips a float's sign, a zero's too — WGSL's negation of 0.0 is −0.0, where
 *  `0 - x` gives 0, and a kernel may write the sign of a zero (a field's voxel on a face, inside) —,
 *  an integer has no −0; `~` flips a word's bits, an abstract integer's as a signed integer's. */
export const PREFIX: Record<string, (value: string, type: Type) => string> = {
  '-': (value, type) => {
    const kind = kindOf(type)
    return kind === 'f' || kind === 'AF' ? `$b("*",-1,${value})` : `$b("-",0,${value})`
  },
  '!': (value) => `(!${value})`,
  // An abstract integer's complement is a signed one's, −1 − x: its bits are no 32 of a word.
  '~': (value, type) =>
    kindOf(type) === 'AI' ? `$b("-",-1,${value})` : `$b("^",${value},0xffffffff)`,
}
