// A vector's or a matrix's constructor in its long form, `vec2<f32>(…)`, `mat2x2<f32>(…)`, is read and
// typed as its short form, `vec2f(…)`, `mat2x2f(…)`: a function's, a module constant's, with no
// argument the zero — so its operators are its type's, a float one rounded in binary32.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from './shaderRun.fixture.ts'
import { ExpressionTranslator } from './shaderRunExpressions.fixture.ts'
import { F32_SCOPE } from './shaderRunF32.fixture.ts'
import { tokens } from './shaderRunTokens.fixture.ts'
import { programTypes } from './shaderRunTypes.fixture.ts'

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
