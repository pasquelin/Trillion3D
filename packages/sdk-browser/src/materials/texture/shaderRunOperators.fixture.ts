// The binary operators of WGSL on two scalars, which `shaderRun` (`shaderRun.fixture.ts`) applies
// component by component.

/** The product of two scalars: a product of two 32-bit integers a double cannot hold exactly is taken
 *  modulo 2³², as the shader's integer wraps, so that a hash's multiplications keep their low bits. */
const product = (a: number, b: number) => {
  const exact = a * b
  if (Number.isSafeInteger(exact) || !Number.isInteger(a) || !Number.isInteger(b)) return exact
  if (Math.abs(a) >= 2 ** 32 || Math.abs(b) >= 2 ** 32) return exact
  return Number(BigInt.asUintN(32, BigInt(a) * BigInt(b)))
}

/** WGSL's integer quotient of `a` by `b`, both read as `u32` (`>>>0`) or `i32` (`|0`) by `as`:
 *  truncated toward zero; `a` where `b` is zero, and where an `i32`'s least is divided by −1. */
const quotient = (as: (x: number) => number) => (a: number, b: number) => {
  const x = as(a),
    y = as(b)
  return y === 0 || (x === -(2 ** 31) && y === -1) ? x : as(Math.trunc(x / y))
}
/** WGSL's integer remainder of `a` by `b`, read as `quotient` reads them: of the dividend's sign;
 *  zero where `b` is zero, and where an `i32`'s least is divided by −1. */
const remainder = (as: (x: number) => number) => (a: number, b: number) => {
  const x = as(a),
    y = as(b)
  return y === 0 || (x === -(2 ** 31) && y === -1) ? 0 : as(x % y)
}
const asU32 = (x: number) => x >>> 0
const asI32 = (x: number) => x | 0
/** An abstract integer as `remainder` reads it, and as its quotient and product give it: its exact
 *  value, held by a double, no −0 (`0/-2`, `0*-2`: an integer has none). */
const asAbstract = (x: number) => x + 0
/** The quotient of abstract integers truncated toward zero, exact: the dividend less its
 *  remainder is a multiple of `b` a double holds, so its division rounds nothing; `a` where `b` is
 *  zero. */
const abstractQuotient = (a: number, b: number) => (b === 0 ? a : asAbstract((a - (a % b)) / b))
/** The product of abstract integers, never wrapped to a word: exact up to 2⁵³. */
const abstractProduct = (a: number, b: number) => asAbstract(a * b)

const sum = (a: number, b: number) => a + b
const difference = (a: number, b: number) => a - b

/** Each operator's result on two scalars, by the kind the translator names it with
 *  (`shaderRunExpressions.fixture.ts`, by its result's type): a word's, `u` or `i`, the read of its
 *  type wrapping it to 32 bits — a product's low bits kept where a double cannot hold it, a division
 *  and a remainder of their own, `/u` and `%u` of `u32`, `/i` and `%i` of `i32`, a right shift of a
 *  `u32`, `>>u`, the logical one, of an `i32`, `>>i`, the arithmetic one —; an abstract integer's,
 *  `a`, its exact value's, held by a double, its product, division, remainder and right shift no
 *  read of a word; a float's, `f`, and a half's, `h`, a double's; an arithmetic operator with no suffix is one of
 *  unknown type, its product a word's where its operands are whole. The bitwise operators, `<<`
 *  and the comparisons take no suffix: they are the same for every type, their result read as its
 *  type. */
export const SCALAR: Record<string, (a: number, b: number) => number | boolean> = {
  '+': sum,
  '-': difference,
  '*': product,
  '/': (a, b) => a / b,
  '%': (a, b) => a % b,
  '+u': sum,
  '+i': sum,
  '+f': sum,
  '-u': difference,
  '-i': difference,
  '-f': difference,
  '*u': product,
  '*i': product,
  '+a': sum,
  '-a': difference,
  '*a': abstractProduct,
  '*f': (a, b) => a * b,
  '/f': (a, b) => a / b,
  '%f': (a, b) => a % b,
  '+h': sum,
  '-h': difference,
  '*h': (a, b) => a * b,
  '/h': (a, b) => a / b,
  '%h': (a, b) => a % b,
  '/u': quotient(asU32),
  '/i': quotient(asI32),
  '%u': remainder(asU32),
  '%i': remainder(asI32),
  '/a': abstractQuotient,
  '%a': remainder(asAbstract),
  '<': (a, b) => a < b,
  '>': (a, b) => a > b,
  '<=': (a, b) => a <= b,
  '>=': (a, b) => a >= b,
  '==': (a, b) => a === b,
  '!=': (a, b) => a !== b,
  '>>': (a, b) => a >>> b,
  '>>u': (a, b) => a >>> b,
  '>>i': (a, b) => (a | 0) >> b,
  '>>a': (a, b) => Math.floor(a / 2 ** b),
  '<<': (a, b) => (a << b) >>> 0,
  '&': (a, b) => (a & b) >>> 0,
  '|': (a, b) => (a | b) >>> 0,
  '^': (a, b) => (a ^ b) >>> 0,
}
