// The WGSL built-ins and operators `shaderRun` (`shaderRun.fixture.ts`) runs a shader with, in
// JavaScript double precision.
import { f32Bits, fromF32Bits } from '../../../../math/src/float/bits.ts'
import { cross } from '../../../../math/src/vector/vectorTuple.ts'
import { fromHalf, toHalf } from '../../../../math/src/float/half.ts'
import { SCALAR } from './shaderRunOperators.fixture.ts'
import { Mat, Mat2Rows, Mat3, matrixProduct } from './shaderRunMatrix.fixture.ts'
import {
  constructors,
  float,
  half,
  int,
  type Scalar,
  type Value,
  type Vec,
} from './shaderRunConstructors.fixture.ts'
import { resources } from './shaderRunResources.fixture.ts'

const LETTERS = { x: 0, y: 1, z: 2, w: 3, r: 0, g: 1, b: 2, a: 3 } as Record<string, number>

/** `f` applied component by component, scalars broadcast to the vectors' size: plain loops, so a
 *  kernel run as JavaScript makes one array a result and nothing a component. `numbers` is what `f`
 *  gives where every part is a number: one, two or three of them, the most of what a kernel calls,
 *  go straight to it, with no list made for the call. */
export const each =
  (f: (...parts: Scalar[]) => Scalar, numbers: (...parts: number[]) => Scalar = f) =>
  (...args: Value[]): Value => {
    const count = args.length
    let size = -1
    for (let k = 0; k < count; k++) {
      const arg = args[k]
      if (Array.isArray(arg)) {
        size = arg.length
        break
      }
    }
    const [a, b, c] = args
    if (size < 0) {
      if (typeof a === 'number') {
        if (count === 1) return numbers(a)
        if (typeof b === 'number') {
          if (count === 2) return numbers(a, b)
          if (count === 3 && typeof c === 'number') return numbers(a, b, c)
        }
      }
      return f(...(args as Scalar[]))
    }
    const out = new Array<Scalar>(size)
    for (let i = 0; i < size; i++) {
      const x = partOf(a, i)
      if (typeof x === 'number') {
        if (count === 1) {
          out[i] = numbers(x)
          continue
        }
        const y = partOf(b, i)
        if (typeof y === 'number') {
          if (count === 2) {
            out[i] = numbers(x, y)
            continue
          }
          const z = partOf(c, i)
          if (count === 3 && typeof z === 'number') {
            out[i] = numbers(x, y, z)
            continue
          }
        }
      }
      out[i] = f(...args.map((arg) => partOf(arg, i)))
    }
    return out
  }

/** Component `i` of `value`, a scalar the same at each. */
const partOf = (value: Value, i: number) => (Array.isArray(value) ? value[i] : value) as Scalar

const n = (value: Scalar) => Number(value)

/** Whether `value` is a matrix (`shaderRunMatrix.fixture.ts`). */
const isMatrix = (value: Value) =>
  value instanceof Mat || value instanceof Mat3 || value instanceof Mat2Rows

/** `v` rounded by `round`, a number or each of a vector's; a whole number a double holds exactly as
 *  it is where `whole` keeps it. */
export function roundedBy<T>(v: T, round: (x: number) => number, whole: boolean): T {
  if (typeof v === 'number') return (whole && Number.isSafeInteger(v) ? v : round(v)) as T
  return (Array.isArray(v) ? v.map((x) => roundedBy(x, round, whole)) : v) as T
}

/** A binary operator at the precision `round` gives a float, where one is given: a float operator's
 *  (`f`) operands and result rounded, a half's (`h`) by `half` where one is given, else by `round`,
 *  an operator of unknown type's where they are no whole number, a word's (`u`, `i`) or an abstract
 *  integer's (`a`) never. */
function $b(op: string, a: Value, b: Value, round?: (x: number) => number, half = round): Value {
  const kind = op[op.length - 1]
  if (!round || kind === 'u' || kind === 'i' || kind === 'a') return operate(op, a, b)
  const whole = kind !== 'f' && kind !== 'h'
  const by = kind === 'h' ? half! : round
  return roundedBy(operate(op, roundedBy(a, by, whole), roundedBy(b, by, whole)), by, whole)
}

/** A binary operator: a matrix times a vector, otherwise component-wise. */
function operate(op: string, a: Value, b: Value): Value {
  const apply = SCALAR[op]
  // Two numbers, the most of what a kernel runs: no matrix to multiply, no vector to broadcast.
  if (typeof a === 'number' && typeof b === 'number') return apply(a, b)
  const left = Array.isArray(a),
    right = Array.isArray(b)
  // Neither a number nor a vector: a matrix, else a scalar of another kind.
  if ((!left && isMatrix(a)) || (!right && isMatrix(b))) {
    // A matrix takes part in the products `matrixProduct` makes alone — a 4×4 by a 4×4, a matrix
    // by a vector and a vector by a matrix —: anything else on one is refused, not run.
    const vector = left || right
    const product =
      op[0] === '*' && (vector || (a instanceof Mat && b instanceof Mat))
        ? matrixProduct(a, b)
        : undefined
    if (product) return product
    throw new Error(`shaderRun runs no '${op}' on these matrix operands`)
  }
  if (!left && !right) return apply(n(a as Scalar), n(b as Scalar))
  const size = ((left ? a : b) as Vec).length
  const out = new Array<number | boolean>(size)
  for (let i = 0; i < size; i++)
    out[i] = apply(
      n(left ? (a as Vec)[i] : (a as Scalar)),
      n(right ? (b as Vec)[i] : (b as Scalar)),
    )
  return out
}

/** A swizzle: one component, or a vector of several; on a structure, its member of that name. */
function $sw(value: Vec | Record<string, unknown>, name: string) {
  if (!Array.isArray(value)) return value[name]
  if (name.length === 1) return value[LETTERS[name]]
  const parts = new Array<number | boolean>(name.length)
  for (let i = 0; i < name.length; i++) parts[i] = value[LETTERS[name[i]]]
  return parts
}

/** The JavaScript text assigning `value` to the translated `target`: through `$set` where the
 *  target is a swizzle's one component, or a structure's member spelled as a swizzle of several
 *  (`s.rgb`: WGSL assigns no swizzle of several components, so such a target is a member), through
 *  its pointer's `set` where it is `*p`. */
export const assigned = (target: string, value: string) => {
  const part = /^\$sw\((.*),"(\w+)"\)$/.exec(target),
    pointer = /^\$deref\((.*)\)$/.exec(target)
  if (pointer) return `${pointer[1]}.set(${value})`
  return part ? `$set(${part[1]},"${part[2]}",${value})` : `${target}=${value}`
}

/** A copy of a value: a vector's or an array's elements, a structure's members, a matrix's
 *  columns (one is written column by column). */
export const $cp = <T>(value: T): T => {
  // A scalar is its own copy: most of what a kernel assigns.
  if (typeof value !== 'object' || value === null) return value
  if (Array.isArray(value)) {
    // A vector's components are scalars, their own copies: no call for each.
    const out = new Array(value.length)
    for (let i = 0; i < value.length; i++) {
      const part = value[i]
      out[i] = typeof part !== 'object' || part === null ? part : $cp(part)
    }
    return out as T
  }
  if (value instanceof Mat) return new Mat(value.m) as T
  if (value instanceof Mat3) return new Mat3(value.columns) as T
  if (value.constructor !== Object) return value
  const members = value as Record<string, unknown>,
    out: Record<string, unknown> = {}
  for (const name of Object.keys(members)) out[name] = $cp(members[name])
  return out as T
}

const numeric = (f: (...x: number[]) => number) => each((...x) => f(...x.map(n)), f)
/** WGSL's `round`: to the nearest whole number, a half to the even one (2.5 to 2, −1.5 to −2),
 *  where `Math.round` takes a half up. */
const roundHalfEven = (x: number) => {
  const up = Math.round(x)
  return up - x === 0.5 && up % 2 !== 0 ? up - 1 : up
}
/** A float in [-1, 1] as a signed normalised 16-bit value, its bits. */
const snorm16 = (x: number) => Math.round(Math.min(Math.max(x, -1), 1) * 32767) & 0xffff

/** A float's 32 bits as an unsigned integer, and back: `bitcast`. */
const toBits = each((x) => f32Bits(n(x)))
const toFloat = each((x) => fromF32Bits(n(x)))
const vec = (value: Value) => value as number[]

export const builtins = {
  $b,
  $sw,
  ...resources,
  // WGSL's values are copies: what a name holds is never another name's.
  $cp,
  // A vector's one component (`step.x=1`, `c.a=0`), or a structure's member of that name.
  $set: (base: Vec | Record<string, unknown>, name: string, value: Value) => {
    if (Array.isArray(base)) base[LETTERS[name]] = value as Scalar
    else base[name] = value
  },
  countOneBits: each((x) => {
    let count = 0
    for (let v = n(x) >>> 0; v; v &= v - 1) count++
    return count
  }),
  countLeadingZeros: each((x) => Math.clz32(n(x))),
  // The lowest set bit's rank; all ones (-1 as `i32`) for zero.
  firstTrailingBit: each((x) => (n(x) ? 31 - Math.clz32(n(x) & -n(x)) : 0xffffffff)),
  // The highest bit's rank that differs from the sign, a negative `i32` read through its
  // complement; all ones for none (0, or an `i32` −1).
  firstLeadingBit: each((x) => {
    const v = n(x) < 0 ? ~n(x) : n(x)
    return v ? 31 - Math.clz32(v) : 0xffffffff
  }),
  // An integer result read as its type (`shaderRunExpressions.fixture`): an `i32` signed, a bit
  // search's all ones −1; a `u32` wrapped to 32 bits.
  $signed: each((x) => n(x) | 0),
  $unsigned: each((x) => n(x) >>> 0),
  array: (...values: unknown[]) => values.map($cp),
  ...constructors,
  bitcast_u32: toBits,
  bitcast_vec2u: toBits,
  bitcast_vec3u: toBits,
  bitcast_vec4u: toBits,
  bitcast_f32: toFloat,
  bitcast_vec2f: toFloat,
  bitcast_vec3f: toFloat,
  bitcast_vec4f: toFloat,
  f32: each(float),
  f16: each(half),
  i32: each(int),
  u32: each((x) => int(x) >>> 0),
  min: numeric(Math.min),
  max: numeric(Math.max),
  clamp: numeric((x, lo, hi) => Math.min(Math.max(x, lo), hi)),
  saturate: numeric((x) => Math.min(Math.max(x, 0), 1)),
  abs: numeric(Math.abs),
  floor: numeric(Math.floor),
  fract: numeric((x) => x - Math.floor(x)),
  sign: numeric(Math.sign),
  ceil: numeric(Math.ceil),
  round: numeric(roundHalfEven),
  sin: numeric(Math.sin),
  cos: numeric(Math.cos),
  asin: numeric(Math.asin),
  acos: numeric(Math.acos),
  atan: numeric(Math.atan),
  tan: numeric(Math.tan),
  atan2: numeric(Math.atan2),
  sqrt: numeric(Math.sqrt),
  inverseSqrt: numeric((x) => 1 / Math.sqrt(x)),
  // Two halves in one word, the first in the low bits, and back.
  pack2x16float: (v: Value) => (toHalf(vec(v)[0]) | (toHalf(vec(v)[1]) << 16)) >>> 0,
  unpack2x16float: (word: Value) => [
    fromHalf(n(word as Scalar) & 0xffff),
    fromHalf(n(word as Scalar) >>> 16),
  ],
  // Two signed normalised 16-bit values in one word, the first in the low bits, and back.
  pack2x16snorm: (v: Value) => (snorm16(vec(v)[0]) | (snorm16(vec(v)[1]) << 16)) >>> 0,
  unpack2x16snorm: (word: Value) => [
    Math.max(((n(word as Scalar) << 16) >> 16) / 32767, -1),
    Math.max((n(word as Scalar) >> 16) / 32767, -1),
  ],
  // Four values of 0 to 1 a byte each, the first in the low bits, and back.
  pack4x8unorm: (v: Value) =>
    vec(v).reduce((w, x, i) => w + Math.round(Math.min(Math.max(x, 0), 1) * 255) * 256 ** i, 0),
  unpack4x8unorm: (w: Value) => [0, 8, 16, 24].map((at) => ((n(w as Scalar) >>> at) & 255) / 255),
  log: numeric(Math.log),
  log2: numeric(Math.log2),
  exp: numeric(Math.exp),
  exp2: numeric((x) => 2 ** x),
  pow: numeric((x, y) => x ** y),
  mix: numeric((a, b, t) => a + (b - a) * t),
  smoothstep: numeric((e0, e1, x) => {
    const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1)
    return t * t * (3 - 2 * t)
  }),
  select: each((no, yes, when) => (when ? yes : no)),
  all: (v: Value) => (Array.isArray(v) ? v.every(Boolean) : !!v),
  any: (v: Value) => (Array.isArray(v) ? v.some(Boolean) : !!v),
  dot: (a: Value, b: Value) => vec(a).reduce((sum, x, i) => sum + x * vec(b)[i], 0),
  length: (v: Value) => (Array.isArray(v) ? Math.hypot(...vec(v)) : Math.abs(n(v as Scalar))),
  distance: (a: Value, b: Value) => Math.hypot(...vec(a).map((x, i) => x - vec(b)[i])),
  reflect: (i: Value, normal: Value) => {
    const d = 2 * vec(i).reduce((sum, x, k) => sum + x * vec(normal)[k], 0)
    return vec(i).map((x, k) => x - d * vec(normal)[k])
  },
  refract: (i: Value, normal: Value, eta: Value) => {
    const d = vec(i).reduce((sum, x, k) => sum + x * vec(normal)[k], 0)
    const e = n(eta as Scalar)
    const k = 1 - e * e * (1 - d * d)
    return vec(i).map((x, c) => (k < 0 ? 0 : e * x - (e * d + Math.sqrt(k)) * vec(normal)[c]))
  },
  faceForward: (e1: Value, e2: Value, e3: Value) =>
    vec(e2).reduce((sum, x, k) => sum + x * vec(e3)[k], 0) < 0 ? vec(e1) : vec(e1).map((x) => -x),
  cross: (a: Value, b: Value) =>
    cross(vec(a) as Parameters<typeof cross>[0], vec(b) as Parameters<typeof cross>[1]),
  normalize: (v: Value) => vec(v).map((x) => x / Math.hypot(...vec(v))),
}
