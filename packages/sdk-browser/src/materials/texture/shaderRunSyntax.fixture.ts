// What the translator (`shaderRunTranslator.fixture.ts`) knows of WGSL's syntax before any program:
// the swizzles, the binary operators' precedence, the template brackets' depth, the prefix operators.
import type { Type } from './shaderRunTypes.fixture.ts'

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

/** The prefix operators that keep their operand's type, each as the JavaScript of its operand's:
 *  `~` flips a `u32`'s bits. */
export const PREFIX: Record<string, (value: string) => string> = {
  '-': (value) => `$b("-",0,${value})`,
  '!': (value) => `(!${value})`,
  '~': (value) => `$b("^",${value},0xffffffff)`,
}
