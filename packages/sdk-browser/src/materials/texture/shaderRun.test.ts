import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from './shaderRun.fixture.ts'
import { Mat } from './shaderRunMatrix.fixture.ts'
import { structMembers, zeroOf } from './shaderRunStructs.fixture.ts'
import { tokens } from './shaderRunTokens.fixture.ts'
import { programTypes } from './shaderRunTypes.fixture.ts'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { PAGED_SHADOW_RENDER_OUT_WGSL } from '../../modules/shadows/kit.fixture.ts'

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

test('a structure’s member spelled as a swizzle of several letters is assigned as its member', () => {
  const { f } = shaderRun<{ f: (s: Record<string, number[]>) => unknown }>(
    `fn f(s:S)->vec3f{
 var t=s;t.rgb=vec3f(0.5);t.xy=vec2f(1.0,2.0);
 return t.rgb+vec3f(t.xy,0.0);
}`,
    ['f'],
    {},
  )
  const s = { rgb: [0, 0, 0], xy: [0, 0] }
  assert.deepEqual(f(s), [1.5, 2.5, 0.5])
  // The copy is written, not the structure it was copied from.
  assert.deepEqual(s, { rgb: [0, 0, 0], xy: [0, 0] })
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

// A template list's `>` closes it before an `=` or another `>` (WGSL's template lists): the tokens
// made `>=` of `array<f32,2>=…`, and a declaration with a value read its value as its type.
test('a `>` closing a template list is a token of its own before `=` or `>`, a comparison `>=` one token', () => {
  assert.deepEqual(tokens('var x:array<f32,2>=y;').slice(5, -1), ['f32', ',', '2', '>', '=', 'y'])
  assert.deepEqual(tokens('p:ptr<function,array<u32,4>>').slice(-3), ['4', '>', '>'])
  assert.deepEqual(tokens('return a<b&&c>=d;'), [
    'return',
    'a',
    '<',
    'b',
    '&&',
    'c',
    '>=',
    'd',
    ';',
  ])
  assert.deepEqual(tokens('if(a<b){x=c>=d;}').slice(-4), ['>=', 'd', ';', '}'])
  assert.deepEqual(tokens('g((a<b),(c>=d))').slice(-5), ['c', '>=', 'd', ')', ')'])
  const { f } = shaderRun<{ f: (a: number, b: number) => number[] }>(
    `fn f(a:f32,b:f32)->vec4f{
 var x:array<f32,2>=array<f32,2>(1.0,2.0);
 let y:array<f32,2>=array<f32,2>(3.0,4.0);
 const z:vec2<f32>=vec2<f32>(5.0,6.0);
 return vec4f(x[1]+y[0],z.y,select(0.0,1.0,a>=b),select(0.0,1.0,x[0]>=y[1]));
}`,
    ['f'],
    {},
  )
  assert.deepEqual(
    [f(2, 1), f(1, 2)],
    [
      [5, 6, 1, 0],
      [5, 6, 0, 0],
    ],
  )
})

// A block comment is no token, as in WGSL. The tokens read its words, and a structure whose body
// holds one — the shadow raster's fragment input, its members told by `/** */` comments — had a
// member made of them, of no type.
test('a block comment is skipped as WGSL skips it: between tokens, over lines, nested, inside a structure', () => {
  assert.deepEqual(tokens('a/* b */+/** c\n *  d */b'), ['a', '+', 'b'])
  assert.deepEqual(tokens('a/* b /* c */ d */-b// e'), ['a', '-', 'b'])
  const out = structMembers(wgslProgram('', [PAGED_SHADOW_RENDER_OUT_WGSL])).of(
    'PagedShadowRenderOut',
  )!
  assert.deepEqual(
    out.map((member) => member.key),
    ['position', 'row', 'uv', 'window', 'clip', 'masked'],
  )
  const { f } = shaderRun<{ f: () => unknown }>(
    'struct S{\n a:f32,\n /** A pair. */\n b:vec2u,\n}\nfn f()->S{var s:S;return s;}',
    ['f'],
    {},
  )
  assert.deepEqual(f(), { a: 0, b: [0, 0] })
})

// The runner, all doubles, made an integer of a quotient only at a return, an index or a constructor:
// `pixel/vec2u(SP_GROUP)` inside an expression gave fractions where WGSL truncates (974ce715c6). The
// operands' types — parameters, locals, literals, casts, module values, members — tell it now.
test('a division or a remainder of integers truncates toward zero wherever it stands, by its operands’ types; a float one does not', () => {
  type V = number[]
  const run = shaderRun<{
    f: (a: number, b: number, c: number) => V
    g: (p: V, q: V) => V
    h: (a: number, b: number) => V
    k: (a: number) => V
    tile: (pixel: V) => V
    rows: () => number
  }>(
    `const SP_GROUP=8u;
struct Sp{size:vec2u}
@group(0) @binding(0) var<uniform> sp:Sp;
fn half(v:u32)->f32{return f32(v);}
fn f(a:u32,b:u32,c:u32)->vec4f{return vec4f(f32((a/b)*c),f32(c+a/b),half(a/b),f32((a-4u*b)/b));}
fn g(p:vec2u,q:vec2i)->vec4f{let s=vec2u(2u,4u);return vec4f(vec2f(p/s),vec2f(q/vec2i(2,-2)));}
fn h(a:i32,b:i32)->vec2f{return vec2f(f32(u32(a)/u32(b))+0.5,f32(a)/f32(b));}
fn k(a:i32)->vec3f{let x=a/2;var y:i32=a;y/=2;return vec3f(f32(x)+0.5,f32(y%(-4))+0.5,f32(u32(a)%2u));}
fn tile(pixel:vec2u)->vec2f{return vec2f(pixel/vec2u(SP_GROUP));}
fn rows()->f32{return f32((sp.size.x+SP_GROUP-1u)/SP_GROUP)+0.5;}`,
    ['f', 'g', 'h', 'k', 'tile', 'rows'],
    { sp: { size: [18, 9] } },
  )
  // `u32`: inside a product, a sum and a call; a difference below zero wraps before it is divided.
  assert.deepEqual(run.f(7, 2, 3), [9, 6, 3, 2147483647])
  // Vectors: `vec2u` by `vec2u`, `vec2i` toward zero on either side of it.
  assert.deepEqual(run.g([7, 9], [-7, 7]), [3, 2, -3, -3])
  // A cast to `u32` divides as one; a division of `f32` keeps its fraction.
  assert.deepEqual(run.h(7, 2), [3.5, 3.5])
  // A local of an `i32` quotient, an assigned quotient, a remainder of the dividend's sign, a `u32`'s.
  assert.deepEqual(run.k(-7), [-2.5, -2.5, 1])
  // A module's constant and a binding's member: the view probes' tiles and rows.
  assert.deepEqual(run.tile([17, 9]), [2, 1])
  assert.equal(run.rows(), 3.5)
})

// WGSL's `round` takes a half to the even whole number; the runner's took it up (`Math.round`).
test('round takes a half to the even whole number, a scalar and a vector’s each component', () => {
  const { f, g } = shaderRun<{ f: (x: number) => number; g: (v: number[]) => number[] }>(
    'fn f(x:f32)->f32{return round(x);}\nfn g(v:vec3f)->vec3f{return round(v);}',
    ['f', 'g'],
    {},
  )
  // `+ 0` reads the −0 of −0.5 as 0.
  const halves = [0.5, -0.5, 1.5, -1.5, 2.5, -2.5]
  const even = [0, 0, 2, -2, 2, -2]
  assert.deepEqual(
    halves.map((x) => f(x) + 0),
    even,
  )
  assert.deepEqual(
    [...g(halves.slice(0, 3)), ...g(halves.slice(3))].map((x) => x + 0),
    even,
  )
  // Away from a half, the nearest.
  assert.deepEqual([0.4, 1.6, -2.6, 3].map(f), [0, 2, -3, 3])
})

// WGSL's negation flips a float's sign, a zero's too, where `0 - x` gives 0 for 0.0.
test('a float negated flips its sign, a zero’s too, a scalar and a vector’s each component', () => {
  const { f, g } = shaderRun<{ f: (x: number) => number; g: (v: number[]) => number[] }>(
    'fn f(x:f32)->f32{return -x;}\nfn g(v:vec2f)->vec2f{return -v;}',
    ['f', 'g'],
    {},
  )
  assert.ok(Object.is(f(0), -0), '−0.0 for 0.0')
  assert.equal(f(-2), 2)
  assert.deepEqual(g([0, -0]), [-0, 0])
})

// WGSL makes a module variable or an override declared with no type of its value's concrete type,
// an abstract integer an `i32`; a constant alone stays abstract. Typed abstract, the variable's
// operators ran at its exact value: 0x7fffffff + 1 never wrapped, its half was 2³⁰.
test('a module variable or override of an abstract value is of its concrete type, a constant abstract', () => {
  const text = `var<private> x=0x7fffffff;
override o=0x7fffffff;
const c=0x7fffffff;
fn f()->i32{x=x+1;return x/2;}
fn g()->i32{return (o+1)/2;}
fn h()->i32{return i32((c+1)/2);}`
  const { values } = programTypes(text)
  assert.deepEqual(
    ['x', 'o', 'c'].map((name) => values.get(name)),
    ['i32', 'i32', 'AI'],
  )
  const run = shaderRun<{ f: () => number; g: () => number; h: () => number }>(
    text,
    ['f', 'g', 'h'],
    // An override with no type the pipeline gives: here the scope.
    { o: 0x7fffffff },
  )
  assert.deepEqual([run.f(), run.g(), run.h()], [-1073741824, -1073741824, 1073741824])
})

// A module variable or override whose value is a name is of that name's type, `true` or `false` a
// `bool`: read as a literal, a name was an abstract integer, so an `i32`, and `y/2.0` truncated 1.5
// to 0; `false`, its `e` read as an exponent, an `f32`.
test('a module variable or override whose value is a name or a bool literal is of that type', () => {
  const text = `const h=1.5;
alias F=f32;
const t:F=2.5;
var<private> y=h;
override z=t;
var<private> b=false;
override on=true;
fn f()->f32{return y/2.0;}
fn g()->f32{return z/2.0;}`
  const { values } = programTypes(text)
  assert.deepEqual(
    ['y', 'z', 'b', 'on'].map((name) => values.get(name)),
    ['f32', 'f32', 'bool', 'bool'],
  )
  const run = shaderRun<{ f: () => number; g: () => number }>(text, ['f', 'g'], { z: 2.5 })
  assert.deepEqual([run.f(), run.g()], [0.75, 1.25])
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
