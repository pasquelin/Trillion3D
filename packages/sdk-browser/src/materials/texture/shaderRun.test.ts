import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from './shaderRun.fixture.ts'
import { structMembers } from './shaderRunStructs.fixture.ts'
import { tokens } from './shaderRunTokens.fixture.ts'
import { programTypes } from './shaderRunProgramTypes.fixture.ts'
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
