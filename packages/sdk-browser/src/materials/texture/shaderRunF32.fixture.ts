// `shaderRun`'s built-ins (`shaderRunBuiltins.fixture.ts`) in IEEE-754 binary32, the precision a GPU
// shades in. What it rounds:
//  - every float operator (`+f`, `-f`, `*f`, `/f`, `%f`, a float negation), its operands and its
//    result, once each — a half's (`+h`, `-h`, `*h`, `/h`, `%h`) to the nearest half, binary16 —,
//    as a GPU that neither fuses nor reassociates would, a float literal or input so rounding where
//    it is read; a word's operator (`u`, `i`) or an abstract integer's
//    (`a`) never — a `u32` or an `i32` is exact on 32 bits, an abstract integer at its exact value,
//    and a hash's word past 2²⁴ rounded to a float's would lose its low bits.
//    The runner names each operator by its type (`shaderRunExpressions.fixture.ts`) and rounds by
//    that name (`$b`'s precision); an operator of unknown type keeps a whole number exact;
//  - `f32(…)`, `vec2f`, `vec3f`, `vec4f`, `dot`, `cross`, `length`, `normalize`, `mix`, each step;
//  - the results of `sqrt`, `inverseSqrt`, `exp`, `atan2`, `pow`, `abs`, `sign`, `max` and `clamp`
//    (a whole number kept exact: these have no type to go by): `pow`, `exp` and `atan2` only as
//    exact as the host's `Math`, one rounding of its double, not correctly rounded binary32.
// Every other built-in (`fract`, `floor`, `sin`, `cos`, `exp2`, `log2`, `smoothstep`, `min`,
// `saturate`, `step`, …) runs in the runner's doubles, its result rounded only where a float
// operator next reads it. WGSL's bounds are wider (`atan2` 4096 ULP, `inverseSqrt` 2 ULP): the errors
// measured with this scope are those of the arithmetic, a lower bound of a device's.
import { builtins, each, roundedBy } from './shaderRunBuiltins.fixture.ts'
import { vector, type Vec } from './shaderRunConstructors.fixture.ts'
import { cross } from '../../../../../tests/gpu/math/f32Vec3.ts'
import { halfRound } from '../../../../math/src/float/half.ts'

type Value = number | boolean | Vec

/** `v` as a built-in's result is held, a number or each of a vector's: a whole number a double holds
 *  exactly as it is (`max` of two words is a word), any other rounded to the nearest binary32. */
const single = <T>(v: T): T => roundedBy(v, Math.fround, true)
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

/** A value converted to `f32`, as a float whatever it was. */
const toF32 = (x: unknown) => Math.fround(Number(x))

/** A vector's direction, a scalar's sign: a vector in gives a vector out. */
function normalize(v: number): number
function normalize(v: number[]): number[]
function normalize(v: number | number[]): number | number[] {
  if (typeof v === 'number') return Math.fround(v / Math.abs(v))
  const r = Math.fround(1 / Math.sqrt(dot(v, v)))
  return v.map((x) => Math.fround(x * r))
}

/** The runner's operators and the built-ins a shading reads, in binary32. */
export const F32_SCOPE = {
  // A half's operator (`h`) rounds to the nearest half, every other float one to binary32.
  $b: (op: string, a: Value, b: Value) => builtins.$b(op, a, b, Math.fround, halfRound),
  // A conversion to `f32` is a float whatever it converts: a word past 2²⁴ rounds.
  f32: each(toF32),
  vec2f: vector(2, toF32),
  vec3f: vector(3, toF32),
  vec4f: vector(4, toF32),
  dot,
  cross: (a: Value, b: Value) => cross(num(a), num(b)),
  // A scalar's length is its magnitude, its normal its sign.
  length: (v: number | number[]): number =>
    typeof v === 'number' ? Math.abs(v) : Math.fround(Math.sqrt(dot(v, v))),
  normalize,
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
