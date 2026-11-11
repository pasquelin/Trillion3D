import { HALF_MAX } from '../constants.ts'
import { f32Bits, fromF64Words } from './bits.ts'

/**
 * The value of a half float's sixteen bits (IEEE 754 binary16): a normal half
 * `(1 + fraction / 1024) * 2 ** (exponent - 15)`, a subnormal one `fraction * 2 ** -24`, negated
 * when the sign bit is set (-0 kept). Exponent 31 reads by the normal rule, `2 ** 16` and up: a
 * caller that meets infinity or NaN decodes it itself.
 *
 * A normal half is exact in a double, so its double is written as bits: the sign, the exponent
 * rebiased by 1023 − 15, the ten fraction bits on top of the double's fifty-two (`fromF64Words`).
 * A subnormal half takes the product, `-0` its sign.
 */
export function fromHalf(bits: number) {
  const exponent = (bits >> 10) & 31,
    fraction = bits & 1023
  if (exponent === 0) {
    const magnitude = fraction * 2 ** -24
    return bits & 0x8000 ? -magnitude : magnitude
  }
  return fromF64Words(((bits & 0x8000) << 16) | ((exponent + 1008) << 20) | (fraction << 10), 0)
}

/** The bits of the half float +∞: exponent all ones, no mantissa. A larger magnitude's sign is
 *  ORed onto it. */
const HALF_INFINITY = 0x7c00

/** The bits of the half float 1: the alpha a colour of half floats is widened with. */
export const HALF_ONE = 0x3c00

/**
 * The nearest half float of `value`, its sixteen bits (IEEE 754 binary16, ties to even; NaN stays
 * a quiet NaN of the same sign): no allocation, a per-frame reader calls it. The float32 bits are
 * rounded once more; a float64 that float32 rounding put exactly on a tie is decided by the side
 * of the tie it lies on, so no double rounding.
 */
export function toHalf(value: number) {
  const bits = f32Bits(value),
    sign = (bits >>> 16) & 0x8000,
    magnitude = bits & 0x7fffffff
  if (magnitude >= 0x47800000) return sign | (magnitude > 0x7f800000 ? 0x7e00 : HALF_INFINITY)
  const rounded = Math.fround(value)
  return nearestHalf(
    sign,
    magnitude,
    rounded === value ? undefined : Math.abs(value) > Math.abs(rounded),
  )
}

/**
 * The bits of the half nearest the float32 `magnitude` (below the overflow, `0x47800000`), `sign`
 * ORed on: a tie goes up where `beyond` says the value lies past the float32 that rounding put on
 * it, else to the even half.
 */
function nearestHalf(sign: number, magnitude: number, beyond?: boolean) {
  const exponent = magnitude >>> 23,
    normal = exponent > 112,
    shift = normal ? 13 : 126 - exponent
  if (shift > 24) return sign
  // A normal half rebiased in place; a subnormal one counts steps of 2^-24.
  const kept = normal ? magnitude - 0x38000000 : (magnitude & 0x7fffff) | 0x800000,
    half = 1 << (shift - 1),
    rest = kept & (2 * half - 1)
  const up = rest > half || (rest === half && (beyond ?? ((kept >>> shift) & 1) === 1))
  return sign | ((kept >>> shift) + (up ? 1 : 0))
}

/** The bits of the largest finite half, and the float32 magnitude from which the nearest half is
 *  past it: 65520, the tie up to infinity. */
const HALF_MAX_BITS = 0x7bff
const PAST_HALF_MAX = 0x477ff000

/**
 * The bits of the half a half-float texture keeps of the float32 whose bits are `bits`: the
 * nearest, ties to even (`toHalf`), but finite — a magnitude whose nearest half is past the
 * largest finite one is that one, signed, as the engine's float pools clamp their texels — and
 * NaN as zero. Integers alone, no allocation: a page's floats become half floats so, texel by
 * texel.
 */
export function storedHalf(bits: number) {
  const sign = (bits >>> 16) & 0x8000,
    magnitude = bits & 0x7fffffff
  if (magnitude > 0x7f800000) return 0
  if (magnitude >= PAST_HALF_MAX) return sign | HALF_MAX_BITS
  return nearestHalf(sign, magnitude)
}

/** Whether half `bits` is finite: its exponent not 31, which the infinities and NaN take. */
export const halfFinite = (bits: number) => (bits & HALF_INFINITY) !== HALF_INFINITY

/**
 * The bits of the half a half-float texture keeps of half `bits`, by the rule `storedHalf` keeps a
 * float32 by: the same, but finite — an infinity the largest finite half, signed — and NaN as zero.
 * Integers alone: a page's halves are kept so, texel by texel.
 */
export function finiteHalf(bits: number) {
  if (halfFinite(bits)) return bits
  return bits & 1023 ? 0 : (bits & 0x8000) | HALF_MAX_BITS
}

/** The value of half `bits` as a store of it reads back: exponent 31 the infinities (and NaN). */
function halfRead(bits: number) {
  if (halfFinite(bits)) return fromHalf(bits)
  if (bits & 1023) return NaN
  return bits & 0x8000 ? -Infinity : Infinity
}

/**
 * `value` as the nearest half, ties to even, rounded once from the double (`Math.f16round`'s
 * result, which Node 22 lacks) — past the largest finite half, infinity.
 */
export const halfRound = (value: number) => halfRead(toHalf(value))

/**
 * `value` as a half store keeps it: made a float32 first, the precision errors are built in, then
 * the nearest half, ties to even — past the largest finite half, infinity.
 */
export const halfNearest = (value: number) => halfRead(toHalf(Math.fround(value)))

/**
 * `value` made a float32, then the greatest half at or below it: a least bound rounded never above
 * what it bounds. The nearest half steps down until it holds — from zero to `-0`, a negative one
 * outwards —, no further than the last half pattern.
 */
export function halfFloor(value: number) {
  const single = Math.fround(value)
  let bits = toHalf(single)
  while (halfRead(bits) > single && bits !== 0xffff)
    bits = bits === 0 ? 0x8000 : bits & 0x8000 ? bits + 1 : bits - 1
  return halfRead(bits)
}

/**
 * The bits of the smallest half float at or above `value`, a reach a reader never finds below what
 * it bounds: 0 for a value that is no positive number, the infinity's bits (`0x7c00`) past the
 * largest finite half. The nearest half steps up until it holds.
 */
export function halfCeilBits(value: number) {
  if (!(value > 0)) return 0
  if (value > HALF_MAX) return HALF_INFINITY
  let bits = toHalf(value)
  while (halfRead(bits) < value) bits++
  return bits
}
