import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from './shaderRun.fixture.ts'
import { Mat } from './shaderRunMatrix.fixture.ts'

test('a component is assigned in place, a value held by two names is two values', () => {
  const { f } = shaderRun<{ f: (s: Record<string, number>) => unknown }>(
    `fn f(s:S)->vec4f{
 var p:vec2i=vec2i(1,2);var origin:vec2i=p;p.x+=3;p.y=7;
 var c:vec4f=vec4f(0.0);c.a=1.0;c.g++;
 var rows:array<vec2f,2>;rows[0]=vec2f(1.0);var copy=rows;copy[0].x=5.0;
 s.x=9.0;var t=s;t.x=4.0;
 return vec4f(f32(origin.x+p.x),f32(p.y),c.a+c.g,rows[0].x+copy[0].x+s.x);
}`,
    ['f'],
    {},
  )
  const s = { x: 0 }
  // origin keeps 1 while p becomes 4; a structure's member `x` is its key, not a component, and a
  // copy of the structure is written apart.
  assert.deepEqual(f(s), [5, 7, 2, 15])
  assert.deepEqual(s, { x: 9 })
})

test('a program run again is compiled once, called with its new scope', () => {
  const text = 'fn scaled(x:f32)->f32{return x*k;}'
  let made = 0
  const original = globalThis.Function
  globalThis.Function = new Proxy(original, {
    construct: (target, args) => (made++, Reflect.construct(target, args)),
  })
  try {
    const one = shaderRun<{ scaled: (x: number) => number }>(text, ['scaled'], { k: 2 })
    const two = shaderRun<{ scaled: (x: number) => number }>(text, ['scaled'], { k: 3 })
    assert.deepEqual([one.scaled(2), two.scaled(2)], [4, 6])
    assert.equal(made, 1, 'one translation, one compilation')
  } finally {
    globalThis.Function = original
  }
})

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
  assert.deepEqual(run('var b:array<vec2f,2>;return b;'), [[0, 0], [0, 0]])
  assert.deepEqual(run('var c:array<array<i32,2u>,2>;return c;'), [[0, 0], [0, 0]])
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
  assert.deepEqual(f(), { rows: [[0, 0], [0, 0]], count: [0, 0], deep: [[0], [0]] })
  assert.deepEqual(g(), [[0, 0], [0, 0]])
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
  assert.deepEqual(
    [f(), g(), h().a, h().b],
    [[0, 0, 0], [0, 0, 0, 0], Array(6).fill(0), [0, 0, 0]],
  )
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
  assert.throws(() => run('fn f()->f32{var m:mat2x2f;return 0.0;}'), /mat2x2f/)
  assert.throws(() => run('fn f()->f32{var q:Nope;return 0.0;}'), /Nope/)
  // A value read as its type: `>=` one token, the array's `>` and the sign of its value.
  assert.throws(
    () => run('fn f()->f32{var a:array<f32,2>=array<f32,2>(1.0,2.0);return a[0];}'),
    /array<f32,2>=/,
  )
})
