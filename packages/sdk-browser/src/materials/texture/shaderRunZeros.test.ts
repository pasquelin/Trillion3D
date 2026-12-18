import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from './shaderRun.fixture.ts'
import { zeroOf } from './shaderRunStructs.fixture.ts'

// WGSL zeroes a variable declared with no value, an array's every element too: the runner's arrays
// held none, so an element no statement wrote read `undefined` — a measure NaN from end to end, no
// word said (`flickerMeasureWgsl.ts`'s `variation`, written in the responsive mode alone).
test('an array declared with no value holds its size of zeros, each its element type’s: scalars, vectors, matrices, arrays, structures', () => {
  const run = (body: string) =>
    shaderRun<{ f: () => unknown }>(
      `struct S{x:f32,@align(16) v:vec3<f32>,k:array<u32,2>,on:bool}\nfn f()->S{${body}}`,
      ['f'],
      {},
    ).f()
  assert.equal(run('var a:array<f32,3>;return a[1]+1.0;'), 1, 'an element never written reads 0')
  assert.deepEqual(run('var a:array<f32,3>;return a;'), [0, 0, 0])
  assert.deepEqual(run('var m:array<mat3x3f,1>;return m[0]*vec3f(1.0,2.0,3.0);'), [0, 0, 0])
  assert.deepEqual(run('var b:array<vec2f,2>;return b;'), [
    [0, 0],
    [0, 0],
  ])
  assert.deepEqual(run('var c:array<array<i32,2u>,2>;return c;'), [
    [0, 0],
    [0, 0],
  ])
  assert.deepEqual(run('var e:array<vec2<bool>,1>;return e;'), [[false, false]])
  const s = { x: 0, v: [0, 0, 0], k: [0, 0], on: false }
  assert.deepEqual(run('var d:array<S,2>;return d;'), [s, s])
  // Each element its own: writing one leaves the other zero.
  assert.deepEqual(run('var d:array<S,2>;d[0].k[1]=7u;return d[1].k;'), [0, 0])
})

test('a structure’s array member and an alias of an array are zeroed as WGSL zeroes them', () => {
  const { f, g } = shaderRun<{ f: () => unknown; g: () => unknown }>(
    `alias Row=array<vec2f,2>;
struct H{rows:Row,count:array<i32,2>,deep:array<array<f32,1>,2>}
fn f()->H{var h:H;return h;}
fn g()->Row{var r:Row;return r;}`,
    ['f', 'g'],
    {},
  )
  assert.deepEqual(f(), {
    rows: [
      [0, 0],
      [0, 0],
    ],
    count: [0, 0],
    deep: [[0], [0]],
  })
  assert.deepEqual(g(), [
    [0, 0],
    [0, 0],
  ])
})

test('an array’s size given by a constant or an override is the count it names, as a declaration or a structure’s member', () => {
  const text = `const N=3u;
override M:u32=2;
const TWICE=N*2u;
struct T{a:array<f32,TWICE>,b:array<f32,M+1>}
fn f()->f32{var a:array<f32,N>;return a;}
fn g()->f32{var b:array<f32,M*2>;return b;}
fn h()->T{var t:T;return t;}`
  type Run = { f: () => number[]; g: () => number[]; h: () => { a: number[]; b: number[] } }
  const { f, g, h } = shaderRun<Run>(text, ['f', 'g', 'h'], {})
  assert.deepEqual([f(), g(), h().a, h().b], [[0, 0, 0], [0, 0, 0, 0], Array(6).fill(0), [0, 0, 0]])
  // An override the pipeline gives, here the scope: a declaration's size reads it.
  const given = 'override K:u32;\nfn f()->f32{var a:array<f32,K>;return a;}'
  assert.deepEqual(shaderRun<{ f: () => number[] }>(given, ['f'], { K: 2 }).f(), [0, 0])
})

test('a zero the runner cannot know throws by its name, never an empty list', () => {
  const run = (text: string, scope: object = {}) =>
    shaderRun<{ f: () => unknown }>(text, ['f'], scope).f()
  // A size no value gives: the name in the error.
  assert.throws(() => run('fn f()->f32{var a:array<f32,K>;return a[0];}'), /\bK\b/)
  assert.throws(() => run('fn f()->f32{var a:array<f32,K>;return a[0];}', { K: 0 }), /no count/)
  assert.throws(
    () => run('struct U{a:array<f32,K>}\nfn f()->U{var u:U;return u;}'),
    /array<f32,K>: its size names K/,
  )
  assert.throws(() => run('fn f()->f32{var a:array<f32>;return a[0];}'), /sized at run time/)
  // A type it has no zero of, a name the text declares nothing of.
  assert.throws(() => run('fn f()->f32{var m:mat4x2f;return 0.0;}'), /mat4x2f/)
  assert.throws(() => run('fn f()->f32{var q:Nope;return 0.0;}'), /Nope/)
  // Tokens past the array's `>`, a value read as its type: refused, never a zero.
  assert.throws(() => zeroOf(['array', '<', 'f32', ',', '2', '>=', 'x']), /array<f32,2>=x/)
})
