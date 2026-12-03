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
