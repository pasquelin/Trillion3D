import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from './shaderRun.fixture.ts'

// WGSL's `firstLeadingBit` and `firstTrailingBit` answer all ones when no bit is found: −1 for an
// `i32`, 4294967295 for a `u32`. A run takes it in any expression, not only in a value the function
// returns: `max(firstLeadingBit(0) - 1, 0)` is 0 on a signed span, as in a pyramid's level choice.
test('a bit not found is −1 for a signed argument and all ones for an unsigned one, wherever it stands', () => {
  const run = shaderRun<{
    signed: (x: number[]) => number[]
    level: (span: number[]) => number
    unsigned: (x: number) => number[]
  }>(
    `fn signed(x:vec2i)->vec2i{return vec2i(firstLeadingBit(x.x),firstTrailingBit(x.y));}
fn level(span:vec2i)->u32{return u32(max(max(firstLeadingBit(span.x),firstLeadingBit(span.y))-1,0));}
fn unsigned(x:u32)->vec2u{return vec2u(firstLeadingBit(x),firstTrailingBit(x));}`,
    ['signed', 'level', 'unsigned'],
    {},
  )
  assert.deepEqual(run.signed([0, 0]), [-1, -1])
  assert.deepEqual(run.signed([-1, 8]), [-1, 3])
  assert.deepEqual(run.signed([5, -4]), [2, 2])
  assert.equal(run.level([0, 0]), 0)
  assert.equal(run.level([0, 1]), 0)
  assert.equal(run.level([6, 2]), 1)
  assert.deepEqual(run.unsigned(0), [0xffffffff, 0xffffffff])
  assert.deepEqual(run.unsigned(12), [3, 2])
})

// WGSL shifts a signed integer right arithmetically, its sign copied in, and an unsigned one
// logically: `-140000 >> 15u` is −5 as an `i32`, and 0xffffffff >> 15u is 131071 as a `u32`.
test('a right shift keeps an i32’s sign and fills a u32 with zeros, a scalar and a vector’s each component', () => {
  const run = shaderRun<{
    signed: (x: number[]) => number[]
    scalar: (x: number) => number
    unsigned: (x: number) => number
  }>(
    `fn signed(x:vec2i)->vec2i{return x>>vec2u(15u);}
fn scalar(x:i32)->i32{let s=x>>2u;return s;}
fn unsigned(x:u32)->u32{return x>>15u;}`,
    ['signed', 'scalar', 'unsigned'],
    {},
  )
  assert.deepEqual(run.signed([-140000, -1]), [-5, -1])
  assert.deepEqual(run.signed([140000, 0]), [4, 0])
  assert.equal(run.scalar(-8), -2)
  assert.equal(run.unsigned(0xffffffff), 131071)
})

// Every integer operator answers in its result's type: an `i32` is signed whatever the operator —
// a shift left, a bitwise and, or, exclusive or, a complement, a sum past 2³¹ —, a `u32` unsigned.
test('every operator whose result is an i32 answers a signed value, every u32 one an unsigned value', () => {
  const run = shaderRun<{
    signed: (a: number[], b: number[]) => number[]
    sum: (a: number) => number
    unsigned: (a: number) => number[]
  }>(
    `fn signed(a:vec4i,b:vec4i)->vec4i{let s=vec4i(a.x<<4u,a.y&b.y,a.z|b.z,a.w^b.w);let t=vec4i(~a.x,s.yzw);return vec4i(t.x,s.y+t.y-t.y,s.z,s.w);}
fn sum(a:i32)->vec2i{let s=a+a;return vec2i(s,s>>1u);}
fn unsigned(a:u32)->vec4u{return vec4u(a<<4u,a&0xffff0000u,a|1u,~a);}`,
    ['signed', 'sum', 'unsigned'],
    {},
  )
  assert.deepEqual(run.signed([-1, -8, -16, -1], [0, -3, 3, 5]), [0, -8, -13, -6])
  assert.deepEqual(run.signed([0x08000000, 0, 0, 0], [0, 0, 0, 0]), [-0x08000001, 0, 0, 0])
  assert.deepEqual(run.sum(0x7fffffff), [-2, -1])
  assert.deepEqual(run.unsigned(0xfffffff1), [0xffffff10, 0xffff0000, 0xfffffff1, 14])
})

// `x++` and `x--` are `x += 1` and `x -= 1`: their result read in the target's type, so an `i32`
// stepped past its greatest is its least and back, as WGSL wraps it.
test('an i32 stepped by ++ or -- past its bounds wraps as x += 1 and x -= 1 do', () => {
  const run = shaderRun<{ step: (a: number[]) => number[] }>(
    `fn step(a:vec2i)->vec2i{var x=a.x;x++;var y=a.y;y--;return vec2i(x,y);}`,
    ['step'],
    {},
  )
  assert.deepEqual(run.step([0x7fffffff, -0x80000000]), [-0x80000000, 0x7fffffff])
  assert.deepEqual(run.step([-1, 1]), [0, 0])
})

// A `u32` sum, difference or product wraps to 32 bits, as an `i32` one does to its sign: `0u - 1u`
// is 4294967295 and `4294967295u + 1u` is 0, a vector's each component, `x -= …` and `x--` alike.
// The values are read through an array, which no constructor or return wraps.
test('a u32 sum, difference, product or step wraps to 32 bits, an i32 product, negation and shift to its sign', () => {
  const run = shaderRun<{
    scalar: (a: number, b: number) => number[]
    vector: () => number[][]
    step: (a: number) => number[]
    signed: (a: number, b: number) => number[]
  }>(
    `fn scalar(a:u32,b:u32)->array<u32,5>{var x=a;x--;var y=b;y+=1u;return array<u32,5>(0u-1u,4294967295u+1u,x,y,b*b);}
fn vector()->array<vec2u,2>{var v=vec2u(0u,1u);v-=vec2u(1u,1u);return array<vec2u,2>(vec2u(0u,4294967295u)+vec2u(4294967295u,1u),v);}
fn step(a:u32)->array<u32,2>{return array<u32,2>(a<<4u,a*a);}
fn signed(a:i32,b:i32)->array<i32,4>{return array<i32,4>(a*a,-b,b<<1u,a<<16u);}`,
    ['scalar', 'vector', 'step', 'signed'],
    {},
  )
  assert.deepEqual(run.scalar(0, 0xffffffff), [0xffffffff, 0, 0xffffffff, 0, 1])
  assert.deepEqual(run.vector(), [
    [0xffffffff, 0],
    [0xffffffff, 0],
  ])
  assert.deepEqual(run.step(0xfffffff1), [0xffffff10, 225])
  assert.deepEqual(run.step(0x10000), [0x100000, 0])
  assert.deepEqual(run.signed(0x10000, -0x80000000), [0, -0x80000000, 0, 0])
  assert.deepEqual(run.signed(46341, 0x7fffffff), [-2147479015, -0x7fffffff, -2, -1257963520])
})

// A function the program declares is of the type it declares, whatever its name: `quadLuma` is no
// quad built-in (those are `quadBroadcast` and `quadSwap…`), and its `f32` squared is no `i32` read
// signed, as the flicker measure's `quadMeasuredLuma(c)*…` was, its first argument a `vec2i`.
test('a declared function is of its declared type, its name like a built-in’s or not', () => {
  const run = shaderRun<{ square: (q: number[]) => number; swap: (q: number[]) => number }>(
    `fn quadLuma(q:vec2i)->f32{return f32(q.x)*0.25;}
fn subgroupLuma(q:vec2i)->f32{return f32(q.y)*0.5;}
fn square(q:vec2i)->f32{let m=quadLuma(q);let s=subgroupLuma(q);return m*m+s*s;}
fn swap(q:vec2i)->f32{return quadLuma(q)-1.0;}`,
    ['square', 'swap'],
    {},
  )
  assert.equal(run.square([1, 1]), 0.0625 + 0.25)
  assert.equal(run.swap([1, 0]), -0.75)
})

// A `select` is of the concrete type among its first two arguments, an `array(…)` of its elements'
// concrete type: an abstract 0 beside a `u32` takes the `u32`'s type, so its all ones stay unsigned.
test('a select or an array of an abstract value and a u32 is of the u32’s type', () => {
  const run = shaderRun<{ f: (a: number, c: boolean) => number[] }>(
    `fn f(a:u32,c:bool)->array<u32,2>{let y=select(0,a,c);let v=array(0,a);return array<u32,2>(y+0u,v[1]+0u);}`,
    ['f'],
    {},
  )
  assert.deepEqual(run.f(0xffffffff, true), [0xffffffff, 0xffffffff])
})

// `~` of an abstract integer is its complement as a signed integer: `~0` is −1, below zero.
test('the complement of an abstract integer is signed', () => {
  const run = shaderRun<{ f: () => boolean[] }>(
    `fn f()->array<bool,2>{let m=~0;return array<bool,2>(m<0,~5==-6);}`,
    ['f'],
    {},
  )
  assert.deepEqual(run.f(), [true, true])
})

// `>>` of an abstract integer shifts its exact value, no `i32` read of it: `0xffffffff>>4` is
// 268435455, not −1; a negative one rounds down as an `i32`'s does, `-9>>1` −5.
test('the right shift of an abstract integer shifts its exact value', () => {
  const run = shaderRun<{ f: () => number[] }>(
    `fn f()->array<i32,2>{let s=0xffffffff>>4;return array<i32,2>(s,-9>>1);}`,
    ['f'],
    {},
  )
  assert.deepEqual(run.f(), [268435455, -5])
})

// `/` and `%` of abstract integers truncate their exact values, no `i32` read of them:
// `0xffffffff/2` is 2147483647, not 0, `0x1ffffffff%3` 1; toward zero below it, `-7/2` −3, `-7%2` −1;
// `0/-2` 0, an integer having no −0 (a double's quotient is −0).
test('a division or a remainder of abstract integers truncates their exact values', () => {
  const run = shaderRun<{ f: () => number[] }>(
    `fn f()->array<i32,5>{let q=0xffffffff/2;let r=0x1ffffffff%3;return array<i32,5>(q,r,-7/2,-7%2,0/-2);}`,
    ['f'],
    {},
  )
  assert.deepEqual(run.f(), [2147483647, 1, -3, -1, 0])
})

// `*` of abstract integers is their exact product, no word's wrap: `0x80000000*0x400000` is 2⁵³,
// which `>>40` takes to 8192 — wrapped to 32 bits, it was 0.
test('the product of abstract integers is exact, past 2³² too', () => {
  const run = shaderRun<{ f: () => number[] }>(
    `fn f()->array<i32,3>{return array<i32,3>(0x80000000*0x400000>>40,0x10001*0x10001>>32,0*-2);}`,
    ['f'],
    {},
  )
  assert.deepEqual(run.f(), [8192, 1, 0])
})

// A function's `const` keeps an abstract value abstract, as a module's does: `k+a` of a `u32` is a
// `u32`, 0xfffffffe and not −2.
test('a function’s const of an abstract integer takes the type of what it meets', () => {
  const run = shaderRun<{ f: (a: number) => (number | boolean)[] }>(
    `fn f(a:u32)->array<u32,2>{const k=0xfffffffe;let s=k+a;return array<u32,2>(s,select(0u,1u,s<5u));}`,
    ['f'],
    {},
  )
  assert.deepEqual(run.f(0), [0xfffffffe, 0])
})

// A bitcast of a word to a word keeps its 32 bits, read as the type it casts to; of a float, the
// float's bits: `bitcast<u32>(-1i)` is all ones, `bitcast<i32>(1.0)` 0x3f800000.
test('a bitcast goes by its operand’s type: a word’s bits as they are, a float’s as its encoding', () => {
  const run = shaderRun<{ f: (a: number, v: number[], x: number) => number[] }>(
    `fn f(a:i32,v:vec2i,x:f32)->array<u32,4>{let w=bitcast<u32>(a);let p=bitcast<vec2u>(v);let s=bitcast<i32>(w);return array<u32,4>(w+0u,p.x+0u,u32(s+2),bitcast<u32>(x));}`,
    ['f'],
    {},
  )
  assert.deepEqual(run.f(-1, [-2, 0], 1), [0xffffffff, 0xfffffffe, 1, 0x3f800000])
})

// A stand-in the program does not declare is of no type, whatever its name: `subgroupMeanOf` is no
// subgroup built-in, `atomicHalf` no atomic one, `textureLoadLuma` no texture read, so none of their
// floats is read as the word of their first argument.
test('an undeclared stand-in named like a built-in is no built-in', () => {
  const run = shaderRun<{ f: (c: number[]) => number[] }>(
    `@group(0) @binding(0) var words:texture_2d<u32>;
fn f(c:vec2i)->vec3f{var w:i32;let m=subgroupMeanOf(c.x);let h=atomicHalf(&w);let l=textureLoadLuma(words,c);return vec3f(m*m,h*h,l*l);}`,
    ['f'],
    { words: {}, subgroupMeanOf: () => 0.5, atomicHalf: () => 0.25, textureLoadLuma: () => 0.75 },
  )
  assert.deepEqual(run.f([1, 2]), [0.25, 0.0625, 0.5625])
})
