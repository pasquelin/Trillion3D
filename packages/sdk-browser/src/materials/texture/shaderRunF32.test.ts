// The single-precision scope (`shaderRunF32.fixture.ts`) is every user's: a shading's vectors and the
// particles' scalars alike. `length` and `normalize` of a scalar are its magnitude and its sign, and
// `mat2x3f` is a matrix of two columns of three, which a vector multiplies from either side.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from './shaderRun.fixture.ts'
import { F32_SCOPE } from './shaderRunF32.fixture.ts'
import { programTypes } from './shaderRunProgramTypes.fixture.ts'
import { binaryType, callType } from './shaderRunTypes.fixture.ts'

test('a scalar’s length and normalize, and a 2×3 matrix by a vector either side, in binary32', () => {
  const run = shaderRun<{
    scalar: (x: number) => number[]
    matrix: (
      a: number[],
      b: number[],
      v: number[],
      w: number[],
    ) => {
      right: number[]
      left: number[]
      column: number[]
    }
  }>(
    `fn scalar(x:f32)->vec2f{return vec2f(length(x),normalize(x));}
struct Products{right:vec3f,left:vec2f,column:vec3f}
fn matrix(a:vec3f,b:vec3f,v:vec2f,w:vec3f)->Products{let m=mat2x3f(a,b);return Products(m*v,w*m,m[1]);}`,
    ['scalar', 'matrix'],
    F32_SCOPE,
  )
  assert.deepEqual(run.scalar(-2.5), [2.5, -1])
  // A 2×3 matrix times a vec2f is a vec3f, a vec3f times it a vec2f: each of its own shape.
  assert.deepEqual(run.matrix([1, 2, 3], [4, 5, 6], [1, 0.5], [1, 1, 1]), {
    right: [3, 4.5, 6],
    left: [6, 15],
    column: [4, 5, 6],
  })
  assert.deepEqual(
    [binaryType('*', 'mat2x3f', 'vec2f'), binaryType('*', 'vec3f', 'mat2x3f')],
    ['vec3f', 'vec2f'],
  )
  assert.equal(binaryType('*', 'mat4x2f', 'mat3x4f'), 'mat3x2f')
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

// A gather is a `vec4` of four texels, a depth texture's too, its texture where it stands: after
// the component asked of a colour texture, first of a depth one.
test('a gather is a vec4 of its texture’s kind, a depth texture’s of f32', () => {
  const types = programTypes('')
  assert.deepEqual(
    [
      callType('textureGather', ['texture_depth_2d', 'sampler', 'vec2f'], types),
      callType(
        'textureGatherCompare',
        ['texture_depth_2d', 'sampler_comparison', 'vec2f', 'f32'],
        types,
      ),
      callType('textureGather', ['AI', 'texture_2d<u32>', 'sampler', 'vec2f'], types),
      callType('textureGather', ['AI', 'texture_2d<i32>', 'sampler', 'vec2f'], types),
      callType('textureSample', ['texture_depth_2d', 'sampler', 'vec2f'], types),
    ],
    ['vec4f', 'vec4f', 'vec4u', 'vec4i', 'f32'],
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

// A half's operator rounds in binary16, as its constructors do: rounded in binary32, the product
// (1 + 2⁻¹⁰)² kept its 2⁻²⁰, and 2048 + 1 stayed 2049, where halves near 2048 are 2 apart and the
// tie goes to the even 2048.
test('every half operator rounds in binary16, its type named by its own suffix', () => {
  const run = shaderRun<{ product: (a: number, b: number) => number; sum: () => number }>(
    `enable f16;
fn product(a:f16,b:f16)->f16{return a*b;}
fn sum()->f16{return f16(2049.0)+f16(1.0);}`,
    ['product', 'sum'],
    F32_SCOPE,
  )
  const near = 1 + 2 ** -10
  assert.equal(run.product(near, near), 1.001953125)
  assert.equal(run.sum(), 2048)
  assert.deepEqual(
    [binaryType('*', 'f16', 'f16'), binaryType('+', 'vec3h', 'AF')],
    ['f16', 'vec3h'],
  )
})
