// The WGSL vector and matrix constructors `shaderRun` (`shaderRun.fixture.ts`) runs a shader with,
// and the scalar conversions they make their components with, in JavaScript double precision.
import { halfRound } from '../../../../math/src/float/half.ts'
import { Mat, Mat2Rows, Mat3, Mat4Rows, columnsOf, type Parts } from './shaderRunMatrix.fixture.ts'

/** A vector: its components. A boolean vector holds booleans. */
export type Vec = Array<number | boolean>
export type Value = number | boolean | Vec | Mat | Mat3 | Mat2Rows | Mat4Rows
export type Scalar = number | boolean

/** A vector constructor: its arguments flattened, one scalar splat to `size`, none the zero. */
export const vector =
  (size: number, convert: (x: Scalar) => number) =>
  (...args: Value[]) => {
    const flat: number[] = args.length ? [] : [convert(0)]
    for (const arg of args as Array<Scalar | Vec>)
      if (Array.isArray(arg)) for (const part of arg) flat.push(convert(part))
      else flat.push(convert(arg))
    return flat.length === 1 ? new Array<number>(size).fill(flat[0]) : flat
  }
export const float = (x: Scalar) => Number(x)
/** A value converted to `f16`: the nearest half, ties to even. */
export const half = (x: Scalar) => halfRound(Number(x))
type Make = (...values: Parts) => Mat | Mat3 | Mat2Rows | Mat4Rows
/** Each matrix constructor by its shape: a matrix of its scalars or its columns, the zero matrix of
 *  none (`columnsOf`). */
const MATRIX = {
  mat2x2: (...values) => Mat2Rows.of(values, 2),
  mat3x2: (...values) => Mat2Rows.of(values, 3),
  mat3x3: (...values) => Mat3.of(values, 3),
  mat2x3: (...values) => Mat3.of(values, 2),
  mat3x4: (...values) => Mat4Rows.of(values, 3),
  mat4x4: (...values) => new Mat(columnsOf(values, 4, 4).flat()),
} satisfies Record<string, Make>
/** A matrix constructor of halves: `make`'s, each scalar it is given the nearest half (`half`). */
const ofHalves =
  (make: Make): Make =>
  (...values) =>
    make(...values.map((v) => (Array.isArray(v) ? v.map(half) : half(v))))
/** Each matrix constructor the runner builds by its name, every shape of floats (`mat2x2f`) and of
 *  halves (`mat2x2h`, `ofHalves`). */
type Shapes = typeof MATRIX
/** The matrix constructors by name, each with its own shape's type. */
type Matrices = { [K in keyof Shapes as `${K}f` | `${K}h`]: Shapes[K] }
export const MATRICES = Object.fromEntries(
  Object.entries(MATRIX).flatMap(([shape, make]) => [
    [`${shape}f`, make],
    [`${shape}h`, ofHalves(make)],
  ]),
) as Matrices
export const int = (x: Scalar) => Math.trunc(Number(x))

/** Each vector and matrix constructor the runner builds, by its name. */
export const constructors = {
  ...MATRICES,
  vec2f: vector(2, float),
  vec3f: vector(3, float),
  vec4f: vector(4, float),
  vec2h: vector(2, half),
  vec3h: vector(3, half),
  vec4h: vector(4, half),
  vec2i: vector(2, int),
  vec3i: vector(3, int),
  vec4i: vector(4, int),
  vec2u: vector(2, (x) => int(x) >>> 0),
  vec3u: vector(3, (x) => int(x) >>> 0),
  vec4u: vector(4, (x) => int(x) >>> 0),
  vec2b: vector(2, (x) => Number(Boolean(x))),
  vec3b: vector(3, (x) => Number(Boolean(x))),
  vec4b: vector(4, (x) => Number(Boolean(x))),
}
