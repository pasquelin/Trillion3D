// `shaderRun`'s built-ins (`shaderRunBuiltins.fixture.ts`) in IEEE-754 binary32, the precision a GPU
// shades in: every float operation rounds once, as a GPU that neither fuses nor reassociates would;
// a float literal or input rounds where it is read; an integer is never rounded — a `u32` word or an
// `i32` is exact on 32 bits, and a hash's word past 2²⁴ rounded to a float's would lose its low bits.
// Transcendentals are correctly rounded, tighter than WGSL's bounds (`atan2` 4096 ULP,
// `inverseSqrt` 2 ULP): the errors measured with this scope are those of the arithmetic, a lower
// bound of a device's.
import { builtins, each, vector, type Vec } from './shaderRunBuiltins.fixture.ts'
import { cross } from '../../../../../tests/gpu/math/f32Vec3.ts'

type Value = number | boolean | Vec

/** `v` as the GPU holds it, a number or each of a vector's: a whole number a double holds exactly
 *  as it is — an `i32` or a `u32`, or one of their sums and products before the runner wraps them
 *  to 32 bits —, any other rounded to the nearest binary32. The runner carries no type to a value:
 *  a float that is a whole number between 2²⁴ and 2⁵³ is the one it cannot round. */
const single = <T>(v: T): T =>
  (typeof v === 'number'
    ? Number.isSafeInteger(v)
      ? v
      : Math.fround(v)
    : Array.isArray(v)
      ? v.map(single)
      : v) as T
const num = (v: Value) => v as number[]
const dot = (a: Value, b: Value) =>
  num(a).reduce(
    (sum, x, i) => (i ? Math.fround(sum + Math.fround(x * num(b)[i])) : Math.fround(x * num(b)[0])),
    0,
  )
/** `fn` component by component, scalars broadcast, every result held as the GPU holds it
 *  (`single`): `max` of two words is the greater word, of two floats the greater float. */
const eachRounded = (fn: (...x: number[]) => number) =>
  each((...x) => single(fn(...(x as number[]))))

/** The runner's operators and the built-ins a shading reads, in binary32. */
export const F32_SCOPE = {
  $b: (op: string, a: Value, b: Value) => single(builtins.$b(op, single(a), single(b))),
  // A conversion to `f32` is a float whatever it converts: a word past 2²⁴ rounds.
  f32: each((x) => Math.fround(Number(x))),
  vec3f: vector(3, (x) => Math.fround(Number(x))),
  vec4f: vector(4, (x) => Math.fround(Number(x))),
  dot,
  cross: (a: Value, b: Value) => cross(num(a), num(b)),
  // A scalar's length is its magnitude, its normal its sign.
  length: (v: Value) =>
    Array.isArray(v) ? Math.fround(Math.sqrt(dot(v, v))) : Math.abs(Number(v)),
  normalize: (v: Value) => {
    if (!Array.isArray(v)) return Math.fround(Number(v) / Math.abs(Number(v)))
    const r = Math.fround(1 / Math.sqrt(dot(v, v)))
    return num(v).map((x) => Math.fround(x * r))
  },
  sqrt: eachRounded(Math.sqrt),
  inverseSqrt: eachRounded((x) => 1 / Math.sqrt(x)),
  exp: eachRounded(Math.exp),
  atan2: eachRounded(Math.atan2),
  abs: eachRounded(Math.abs),
  sign: eachRounded(Math.sign),
  max: eachRounded(Math.max),
  clamp: eachRounded((x, lo, hi) => Math.min(Math.max(x, lo), hi)),
  mix: eachRounded((a, b, t) => Math.fround(a + Math.fround(Math.fround(b - a) * t))),
  pow: eachRounded((x, y) => x ** y),
}
