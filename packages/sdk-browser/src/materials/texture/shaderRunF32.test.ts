// The single-precision scope (`shaderRunF32.fixture.ts`) is every user's: a shading's vectors and the
// particles' scalars alike. `length` and `normalize` of a scalar are its magnitude and its sign, and
// `mat2x3f` is a matrix of two columns of three, which a vector multiplies from either side.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from './shaderRun.fixture.ts'
import { F32_SCOPE } from './shaderRunF32.fixture.ts'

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
