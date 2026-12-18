import { widen } from './value.ts'
import { lerp } from '../../../../math/src/scalar/reals.ts'
import { cross } from '../../../../math/src/vector/vectorTuple.ts'

/** A component of a constant, held to the single precision the shader computes in. */
export const single = Math.fround

/** The components of `a` and `b` combined one to one, a scalar repeated to the wider. */
export function zip(
  a: readonly number[],
  b: readonly number[],
  combine: (x: number, y: number) => number,
) {
  const width = Math.max(a.length, b.length)
  const right = widen(b, width)
  return widen(a, width).map((x, i) => single(combine(x, right[i])))
}

/** The components of `a` each changed by `change`. */
export const each = (a: readonly number[], change: (x: number) => number) =>
  a.map((x) => single(change(x)))

/** The dot product of two constants of the same width. */
export const dotOf = (a: readonly number[], b: readonly number[]) =>
  single(a.reduce((sum, x, i) => sum + x * b[i], 0))

/** The length of a constant. */
export const lengthOf = (a: readonly number[]) => single(Math.sqrt(dotOf(a, a)))

/** A constant scaled to length 1, by a plain division: a vector of length zero is not a number. */
export function normalizedOf(a: readonly number[]) {
  const scale = single(1 / lengthOf(a))
  return a.map((x) => single(x * scale))
}

/** The cross product of two constants of three components (`cross`), each component held to single precision. */
export const crossOf = (a: readonly number[], b: readonly number[]) => cross(a, b).map(single)

/** The base at and below which a power is zero, not the power of a number too small to take a
 *  logarithm of in single precision: 2^-25. */
export const POSITIVE_POW_FLOOR = 2.980233e-8

/** `base` to the power `exponent`, a base at or below `POSITIVE_POW_FLOOR` counting as zero. */
export const positivePow = (base: number, exponent: number) =>
  base <= POSITIVE_POW_FLOOR ? 0 : Math.pow(base, exponent)

/** `a` to `b` by `t`, componentwise, a scalar repeated to the widest. */
export function lerpOf(a: readonly number[], b: readonly number[], t: readonly number[]) {
  const width = Math.max(a.length, b.length, t.length)
  const [x, y, s] = [a, b, t].map((c) => widen(c, width))
  return x.map((v, i) => single(lerp(v, y[i], s[i])))
}
