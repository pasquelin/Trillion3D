// A vector's or a matrix's constructor in its long form, `vec2<f32>(…)`, `mat2x2<f32>(…)`, is read and
// typed as its short form, `vec2f(…)`, `mat2x2f(…)`: a function's, a module constant's, with no
// argument the zero — so its operators are its type's, a float one rounded in binary32.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from './shaderRun.fixture.ts'
import { ExpressionTranslator } from './shaderRunExpressions.fixture.ts'
import { F32_SCOPE } from './shaderRunF32.fixture.ts'
import { Mat3 } from './shaderRunMatrix.fixture.ts'
import { tokens } from './shaderRunTokens.fixture.ts'
import { programTypes } from './shaderRunProgramTypes.fixture.ts'

const typeOfExpression = (text: string) => new ExpressionTranslator(tokens(text)).expression().type

test('a long-form constructor is typed as its short form, of each component type', () => {
  for (const [long, short] of [
    ['vec2<f32>(1.0,2.0)', 'vec2f'],
    ['vec3<f16>(1.0)', 'vec3h'],
    ['vec2<u32>(1u,2u)', 'vec2u'],
    ['vec4<i32>(1)', 'vec4i'],
    ['vec2<bool>(true,false)', 'vec2b'],
    ['vec3<f32>()', 'vec3f'],
    ['mat2x2<f32>(1.0,2.0,3.0,4.0)', 'mat2x2f'],
    ['mat3x2<f16>()', 'mat3x2h'],
  ])
    assert.equal(typeOfExpression(long), short, long)
  const types = programTypes(
    'const A=vec2<f32>(0.5,1.0);const B=vec2<u32>(7u,2u);const C=vec2f(1.0);',
  )
  assert.deepEqual(
    [...types.values],
    [
      ['A', 'vec2f'],
      ['B', 'vec2u'],
      ['C', 'vec2f'],
    ],
  )
})

test('a long-form constructor runs as its short form: rounded, divided, built and zeroed by its type', () => {
  const run = shaderRun<{
    sum: () => number
    quotient: () => number
    product: (a: number) => number[]
    zero: () => number[]
    column: () => number[]
  }>(
    `const K=vec2<f32>(16777216.0,1.0);
const Q=vec2<u32>(7u,2u);
fn sum()->f32{return K.x+K.y;}
fn quotient()->f32{return f32(Q.x/Q.y);}
fn product(a:f32)->vec2<f32>{let m=mat2x2<f32>(a,0.0,0.0,a);return m*vec2<f32>(1.0,2.0);}
fn zero()->vec3<f32>{return vec3<f32>();}
fn column()->vec2<f32>{return mat2x2<f32>()[1];}`,
    ['sum', 'quotient', 'product', 'zero', 'column'],
    F32_SCOPE,
  )
  // 2²⁴ + 1 is past binary32's whole numbers: the float sum rounds it to 2²⁴, a u32 division
  // truncates 7 / 2 to 3.
  assert.equal(run.sum(), 16777216)
  assert.equal(run.quotient(), 3)
  assert.deepEqual(run.product(3), [3, 6])
  assert.deepEqual(run.zero(), [0, 0, 0])
  assert.deepEqual(run.column(), [0, 0])
})

test('a half constructor, long or short, or a conversion to f16 runs and rounds each component to the nearest half', () => {
  const run = shaderRun<{
    vector: (a: number) => number[]
    short: (a: number) => number[]
    matrix: (a: number) => number[][]
    zero: () => number[][]
    scalar: (a: number) => number
  }>(
    `enable f16;
fn vector(a:f32)->vec2<f16>{return vec2<f16>(vec2<f32>(a,1.0006));}
fn short(a:f32)->vec3h{return vec3h(vec3f(a));}
fn matrix(a:f32)->mat2x2<f16>{return mat2x2<f16>(1.0006,f16(a),2.0,3.0);}
fn zero()->mat3x2<f16>{return mat3x2<f16>();}
fn scalar(a:f32)->f16{return f16(a);}`,
    ['vector', 'short', 'matrix', 'zero', 'scalar'],
    F32_SCOPE,
  )
  // Halves near 1 are 2⁻¹⁰ apart: 1.0004 is nearest 1, 1.0006 nearest 1 + 2⁻¹⁰; 2049 lies between
  // the halves 2048 and 2050, a tie that goes to the even one. WGSL builds a half from halves or an
  // abstract literal alone: an f32 is converted first, `f16(a)`, `vec3h(vec3f(a))`.
  assert.deepEqual(run.vector(1.0004), [1, 1 + 2 ** -10])
  assert.deepEqual(run.short(2049), [2048, 2048, 2048])
  assert.equal(run.scalar(2051), 2052)
  assert.deepEqual([...run.matrix(1.0004)[0]], [1 + 2 ** -10, 1])
  const zero = run.zero()
  assert.deepEqual(
    [0, 1, 2].map((k) => [...zero[k]]),
    [
      [0, 0],
      [0, 0],
      [0, 0],
    ],
  )
})

// A matrix parameter written in its long form keeps its type through a product, so the product is a
// float one the single-precision scope rounds: 4097 × 4097 = 16785409 is past binary32's whole
// numbers, which hold it as 16785408; the vector times the matrix, each column's dot, rounds alike.
test('a product with a long-form matrix parameter rounds in binary32 from end to end', () => {
  const run = shaderRun<{
    right: (m: Mat3, v: number[]) => number[]
    left: (m: Mat3, v: number[]) => number[]
  }>(
    `fn right(m:mat2x3<f32>,v:vec2<f32>)->vec3<f32>{return m*v;}
fn left(m:mat2x3<f32>,v:vec3<f32>)->vec2<f32>{return v*m;}`,
    ['right', 'left'],
    F32_SCOPE,
  )
  const m = new Mat3([
    [4097, 1, 0],
    [0, 0, 4097],
  ])
  assert.deepEqual(run.right(m, [4097, 0]), [16785408, 4097, 0])
  assert.deepEqual(run.left(m, [4097, 0, 4097]), [16785408, 16785408])
})
