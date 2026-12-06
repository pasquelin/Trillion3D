import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from './shaderRun.fixture.ts'
import { Mat } from './shaderRunMatrix.fixture.ts'

test('a 4×4 matrix times a 4×4 matrix is their product, the right one applied first', () => {
  const { f } = shaderRun<{ f: (a: Mat, b: Mat, v: number[]) => number[] }>(
    'fn f(a:mat4x4f,b:mat4x4f,v:vec4f)->vec4f{let m=a*b;return m*v;}',
    ['f'],
    {},
  )
  // A scales by two, B translates by (1, 0, 0): A * B moves the point first, then scales it.
  const scale = new Mat([2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1])
  const move = new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 1])
  assert.deepEqual(f(scale, move, [1, 1, 1, 1]), [4, 2, 2, 1])
  assert.deepEqual(f(move, scale, [1, 1, 1, 1]), [3, 2, 2, 1])
})

test('a row vector times a 4×4 matrix is the vector against each column', () => {
  const { f } = shaderRun<{ f: (v: number[], m: Mat) => number[] }>(
    'fn f(v:vec4f,m:mat4x4f)->vec4f{return v*m;}',
    ['f'],
    {},
  )
  // The plane (0, 0, 1, 5) carried by a translation of 2 along z: its offset moves by the plane's normal.
  const move = new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 2, 1])
  assert.deepEqual(f([0, 0, 1, 5], move), [0, 0, 1, 7])
})

// A matrix's constructor takes its components one by one as well as by columns, cut in columns of its
// rows, and none for the zero matrix: `mat2x3f(1,2,3,4,5,6)` made empty columns, `mat3x3f()` none.
test('a matrix is built of its scalars, its columns or nothing, the zero matrix', () => {
  const { f, g } = shaderRun<{ f: () => number[][]; g: () => number[][] }>(
    `fn f()->array<vec3f,6>{let a=mat2x3f(1.0,2.0,3.0,4.0,5.0,6.0);let b=mat3x3f(1.0,2.0,3.0,4.0,5.0,6.0,7.0,8.0,9.0);let c=mat3x3f(vec3f(1.0),vec3f(2.0),vec3f(3.0));return array<vec3f,6>(a[0],a[1],b[2],c[1],mat3x3f()[1],mat2x3f()[1]);}
fn g()->array<vec4f,3>{let m=mat4x4f();return array<vec4f,3>(m[3],vec4f(mat2x2f()[1],mat3x2f()[2]),vec4f(mat2x2f(1.0,2.0,3.0,4.0)[1],mat3x2f(vec2f(5.0),vec2f(6.0),vec2f(7.0))[2]));}`,
    ['f', 'g'],
    {},
  )
  assert.deepEqual(f(), [
    [1, 2, 3],
    [4, 5, 6],
    [7, 8, 9],
    [2, 2, 2],
    [0, 0, 0],
    [0, 0, 0],
  ])
  assert.deepEqual(g(), [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [3, 4, 7, 7],
  ])
})

// WGSL zeroes a matrix declared with no value, of every shape the runner builds: it knew the zero
// of a 4×4 and a 3×3 alone, `var l: mat2x3<f32>;` threw.
test('a matrix declared with no value is the zero matrix, of every shape the runner builds', () => {
  const { f } = shaderRun<{ f: () => number[][][] }>(
    `enable f16;
fn f()->array<vec4f,5>{var a:mat2x3<f32>;var b:mat2x2f;var c:mat3x2f;var d:mat3x3<f16>;var e:mat4x4h;
return array<vec4f,5>(vec4f(a[1],1.0),vec4f(b[1],c[2]),vec4f(vec3f(d[2]),1.0),vec4f(e[3]),vec4f(a*vec2f(1.0)+vec3f(d[0]),2.0));}`,
    ['f'],
    {},
  )
  assert.deepEqual(f(), [
    [0, 0, 0, 1],
    [0, 0, 0, 0],
    [0, 0, 0, 1],
    [0, 0, 0, 0],
    [0, 0, 0, 2],
  ])
})

// A structure's member of a matrix is its zero matrix, of every shape the runner builds: `$zero`
// knew a 4×4 and a 3×3 alone, a `mat2x2f` member read its constructor's text as JSON and threw.
test('a structure declared with no value zeroes its matrix members, of every shape', () => {
  const { f } = shaderRun<{ f: () => number[][] }>(
    `enable f16;
struct S{a:mat2x2f,b:mat3x2<f32>,c:mat2x3f,d:mat3x3h,e:mat4x4f}
fn f()->array<vec4f,4>{var s:S;return array<vec4f,4>(vec4f(s.a[1],s.b[2]),vec4f(s.c[1],1.0),vec4f(vec3f(s.d[2]),1.0),s.e[3]);}`,
    ['f'],
    {},
  )
  assert.deepEqual(f(), [
    [0, 0, 0, 0],
    [0, 0, 0, 1],
    [0, 0, 0, 1],
    [0, 0, 0, 0],
  ])
})
