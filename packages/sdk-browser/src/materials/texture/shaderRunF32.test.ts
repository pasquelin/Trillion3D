// The single-precision scope (`shaderRunF32.fixture.ts`) is every user's: a shading's vectors and the
// particles' scalars alike. `length` and `normalize` of a scalar are its magnitude and its sign, and
// `mat2x3f` is a matrix of two columns of three, which a vector multiplies from either side.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from './shaderRun.fixture.ts'
import { F32_SCOPE } from './shaderRunF32.fixture.ts'
import { callType, programTypes } from './shaderRunTypes.fixture.ts'

test('a scalar’s length and normalize, and a 2×3 matrix by a vector either side, in binary32', () => {
  const run = shaderRun<{
    scalar: (x: number) => number[]
    matrix: (a: number[], b: number[], v: number[], w: number[]) => number[][]
  }>(
    `fn scalar(x:f32)->vec2f{return vec2f(length(x),normalize(x));}
fn matrix(a:vec3f,b:vec3f,v:vec2f,w:vec3f)->array<vec3f,3>{let m=mat2x3f(a,b);let r=w*m;return array<vec3f,3>(m*v,vec3f(r,0.0),m[1]);}`,
    ['scalar', 'matrix'],
    F32_SCOPE,
  )
  assert.deepEqual(run.scalar(-2.5), [2.5, -1])
  assert.deepEqual(run.matrix([1, 2, 3], [4, 5, 6], [1, 0.5], [1, 1, 1]), [
    [3, 4.5, 6],
    [6, 15, 0],
    [4, 5, 6],
  ])
})

// A float operator rounds by its type, not by its value's look: `4097.0 * 4097.0` is a whole number
// past 2²⁴ that binary32 rounds to 16785408, and `3e9 * 3e9` a float product no word wraps. A word's
// product beside them wraps to 32 bits, unrounded.
test('every float operator rounds in binary32 and no word operator does, whatever their values', () => {
  const source = `fn f(x:f32,y:f32,a:u32,b:u32)->array<f32,3>{return array<f32,3>(x*x,y*y,f32((a*b)>>16u));}
fn w(a:u32,b:u32)->u32{let p=a*b;let s=p+b;return s;}`
  const single = shaderRun<{
    f: (...v: number[]) => number[]
    w: (a: number, b: number) => number
  }>(source, ['f', 'w'], F32_SCOPE)
  const double = shaderRun<{ f: (...v: number[]) => number[] }>(source, ['f'], {})
  const product = Number(BigInt.asUintN(32, 0xfffffff1n * 0x7654321n))
  assert.deepEqual(single.f(4097, 3e9, 0xfffffff1, 0x7654321), [
    16785408,
    Math.fround(9e18),
    Math.fround(product >>> 16),
  ])
  assert.deepEqual(double.f(4097, 3e9, 0xfffffff1, 0x7654321).slice(0, 2), [16785409, 9e18])
  assert.equal(single.w(0xfffffff1, 0x7654321), (product + 0x7654321) >>> 0)
})

// A prefix operator is named by its type as a binary one is: a float's negation is a float
// operator, which the scope rounds, so an input binary32 cannot hold is read as the float it is.
test('a float negation is a float operator, rounded whatever its value', () => {
  const run = shaderRun<{ f: (x: number) => number }>(
    'fn f(x:f32)->f32{return -x;}',
    ['f'],
    F32_SCOPE,
  )
  assert.equal(run.f(16777217), -16777216)
})

// `cross`, `transpose` and `textureDimensions` are of the types WGSL gives them: a cross product's
// component is a float the scope rounds, a 4×2 matrix's transpose a 2×4 one, a 3D texture's size a
// `vec3u` and a 1D texture's a `u32`.
test('a cross product, a transpose and a texture’s size are of their WGSL types', () => {
  const run = shaderRun<{ f: (x: number) => number }>(
    'fn f(x:f32)->f32{let c=cross(vec3f(x,0.0,0.0),vec3f(0.0,1.0,0.0));return c.z*c.z;}',
    ['f'],
    F32_SCOPE,
  )
  assert.equal(run.f(4097), 16785408)
  const types = programTypes('var t:texture_3d<f32>;\nvar l:texture_1d<f32>;')
  assert.deepEqual(
    [
      callType('transpose', ['mat4x2f'], types),
      callType('textureDimensions', ['texture_3d<f32>'], types),
      callType('textureDimensions', ['texture_1d<f32>', 'u32'], types),
      callType('textureDimensions', ['texture_storage_2d<rgba8unorm,write>'], types),
    ],
    ['mat2x4f', 'vec3u', 'u32', 'vec2u'],
  )
})

// The float vectors' constructors round alike, two components as three and four.
test('vec2f, vec3f and vec4f round their components alike', () => {
  const run = shaderRun<{ two: (x: number) => number[]; three: (x: number) => number[] }>(
    'fn two(x:f32)->vec2f{return vec2f(x);}\nfn three(x:f32)->vec3f{return vec3f(x);}',
    ['two', 'three'],
    F32_SCOPE,
  )
  const r = 16777216
  assert.deepEqual(
    [run.two(16777217), run.three(16777217)],
    [
      [r, r],
      [r, r, r],
    ],
  )
})
