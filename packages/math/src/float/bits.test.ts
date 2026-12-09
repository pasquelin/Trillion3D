import test from 'node:test'
import assert from 'node:assert/strict'
import { lcgRandom } from '../sequence/random.ts'
import { FLOAT32_MAX, FLOAT32_MIN_NORMAL } from '../constants.ts'
import {
  f32Bits,
  f32Up,
  f64High,
  f64WordsInto,
  fromF32Bits,
  fromF64Hex,
  fromF64Words,
} from './bits.ts'
import { f64Hex } from './bits.fixture.ts'

test('a float32 reads as the bits IEEE 754 gives it, sign and zero kept', () => {
  assert.equal(f32Bits(1), 0x3f800000)
  assert.equal(f32Bits(-2), 0xc0000000)
  assert.equal(f32Bits(0), 0)
  assert.equal(f32Bits(-0), 0x80000000)
  assert.equal(f32Bits(Infinity), 0x7f800000)
  assert.equal(f32Bits(FLOAT32_MIN_NORMAL), 0x00800000)
  assert.equal(f32Bits(2 ** -149), 1)
})

test('a double reads as the float32 it rounds to, and bits read back as that float32', () => {
  const next = lcgRandom(1521)
  for (let i = 0; i < 10_000; i++) {
    const value = (next() - 0.5) * 10 ** Math.floor(next() * 40 - 20)
    const bits = f32Bits(value)
    assert.equal(bits, f32Bits(Math.fround(value)))
    assert.ok(Number.isInteger(bits) && bits >= 0 && bits < 2 ** 32)
    assert.equal(fromF32Bits(bits), Math.fround(value))
  }
  assert.ok(Object.is(fromF32Bits(0x80000000), -0))
  assert.equal(fromF32Bits(-1), fromF32Bits(0xffffffff), 'a word is taken modulo 2³²')
  assert.ok(Number.isNaN(fromF32Bits(0x7fc00000)))
})

test('a double rounds up to the least float32 at or above it, never below, one step at most', () => {
  const next = lcgRandom(1527)
  for (let i = 0; i < 10_000; i++) {
    const value = (next() - 0.5) * 10 ** Math.floor(next() * 90 - 60)
    const up = f32Up(value)
    assert.equal(up, Math.fround(up))
    assert.ok(up >= value, `${up} holds ${value}`)
    const below = fromF32Bits(up > 0 ? f32Bits(up) - 1 : up < 0 ? f32Bits(up) + 1 : 0x80000001)
    assert.ok(below < value, `${below}, the float32 below ${up}, is under ${value}`)
  }
  assert.equal(f32Up(1), 1)
  assert.equal(f32Up(1 + 2 ** -30), 1 + 2 ** -23)
  assert.equal(f32Up(-1 - 2 ** -30), -1)
  assert.equal(f32Up(2 ** -160), 2 ** -149, 'past zero, the least subnormal')
  assert.ok(Object.is(f32Up(-(2 ** -160)), -0))
  assert.equal(f32Up(-(2 ** 130)), -FLOAT32_MAX)
  assert.equal(f32Up(2 ** 130), Infinity)
  assert.ok(Number.isNaN(f32Up(NaN)))
})

/** The low word of the double `value`, read off its two words. */
const f64Low = (value: number) => {
  const words = new Uint32Array(2)
  f64WordsInto(words, 0, value)
  return words[1]
}

test('a double reads as its two words, high then low, and the words read back as that double', () => {
  assert.equal(f64High(1), 0x3ff00000)
  assert.equal(f64Low(1), 0)
  assert.equal(f64High(-0), 0x80000000)
  assert.equal(f64Low(2 ** -1074), 1)
  const next = lcgRandom(1527)
  for (let i = 0; i < 10_000; i++) {
    const value = (next() - 0.5) * 10 ** Math.floor(next() * 600 - 300)
    assert.equal(fromF64Words(f64High(value), f64Low(value)), value)
  }
  assert.ok(Object.is(fromF64Words(0x80000000, 0), -0))
})

test('a double reads back from its sixteen hexadecimal digits, sign and zero kept', () => {
  assert.equal(f64Hex(1), '3ff0000000000000')
  assert.equal(f64Hex(-0), '8000000000000000')
  assert.equal(f64Hex(Number.MIN_VALUE), '0000000000000001')
  for (const value of [1, -0, 0.1, Number.MIN_VALUE, -Infinity, 1e300])
    assert.ok(Object.is(fromF64Hex(f64Hex(value)), value), String(value))
  assert.equal(fromF64Hex('4030000000000000'), 16)
})
