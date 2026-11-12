// matrixElements.ts: sixteen numbers compared bit for bit — the sign of a zero tells two
// translations apart, a NaN left in place is no change — or by value.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  copyInto,
  sameElements,
  sameLinearNear,
  sameMatrixBits,
  sameMatrixFloat32,
  sameRange,
  sameValues,
} from './matrixElements.ts'

test('sameMatrixBits tells the sign of a zero and keeps a NaN equal to itself; sameElements merges both', () => {
  const held = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, NaN, 0, 0, 1]
  const now = held.slice()
  assert.equal(sameMatrixBits(held, now), true, 'a NaN left in place is no change')
  now[13] = -0
  assert.equal(sameMatrixBits(held, now), false, '-0 is not 0')
  now[12] = held[12] = 0
  assert.equal(sameElements(held, now), true, 'by value, -0 is 0')
})

test('the matrix comparisons look at all sixteen elements, the first as the last', () => {
  const held = Array.from({ length: 16 }, (_, k) => k + 1)
  assert.equal(sameMatrixBits(held, held.slice()), true)
  assert.equal(sameMatrixFloat32(held, held.slice()), true)
  for (let k = 0; k < 16; k++) {
    const now = held.slice()
    now[k] += 0.5
    assert.equal(sameMatrixBits(held, now), false, `bits: element ${k}`)
    assert.equal(sameMatrixFloat32(held, now), false, `float32: element ${k}`)
  }
})

test('sameMatrixFloat32: a double that rounds to the held float32 matches, one step off does not', () => {
  const now = Float64Array.from({ length: 16 }, (_, k) => 0.1 * (k + 1))
  const held = new Float32Array(20)
  held.set(now, 4)
  assert.equal(sameMatrixFloat32(held, now, 4), true)
  assert.equal(sameMatrixFloat32(held, now), false, 'read at its offset')
  // 0.1 · 2^-30 below a float32 half step moves no float32; one float32 step moves it.
  now[0] += 0.1 * 2 ** -30
  assert.equal(sameMatrixFloat32(held, now, 4), true)
  now[0] = held[4] * (1 + 2 ** -23)
  assert.equal(sameMatrixFloat32(held, now, 4), false)
  now[0] = held[4]
  held[5] = 0
  now[1] = -0
  assert.equal(sameMatrixFloat32(held, now, 4), true, 'by value, -0 is 0')
  now[1] = held[5] = NaN
  assert.equal(sameMatrixFloat32(held, now, 4), false, 'a NaN never matches')
})

test('copyInto makes a list another’s values, its length too: what sameValues then holds', () => {
  const held = [1, 2, 3, 4, 5]
  copyInto(held, [7, 8])
  assert.deepEqual(held, [7, 8])
  assert.equal(sameValues(held, new Float64Array([7, 8])), true)
  copyInto(held, [1, 2, 3])
  assert.deepEqual(held, [1, 2, 3], 'longer')
})

const SAME_RANGE_KINDS: readonly [string, (values: number[]) => ArrayLike<number>][] = [
  ['Float32Array', (values) => Float32Array.from(values)],
  ['Float64Array', (values) => Float64Array.from(values)],
  ['Uint32Array', (values) => Uint32Array.from(values)],
  ['Int32Array', (values) => Int32Array.from(values)],
  ['a plain array', (values) => [...values]],
]

for (const [kind, kindOf] of SAME_RANGE_KINDS) {
  test(`sameRange on ${kind}: every number compared, within the range asked`, () => {
    const held = kindOf([1, 2, 3, 4])
    assert.equal(sameRange(held, kindOf([1, 2, 3, 4]), 4), true)
    assert.equal(sameRange(held, kindOf([9, 2, 3, 4]), 4), false)
    assert.equal(sameRange(held, kindOf([1, 2, 3, 9]), 4), false)
    assert.equal(sameRange(held, kindOf([1, 2, 3, 9]), 3), true)
    assert.equal(sameRange(held, kindOf([9, 2, 3, 9]), 0), true)
    assert.equal(sameRange(held, kindOf([9, 2, 3, 9]), 2, 1, 1), true)
    assert.equal(sameRange(kindOf([0, 1, 2, 3]), kindOf([1, 2, 3, 4]), 3, 1, 0), true)
  })
}

for (const Kind of [Float32Array, Float64Array]) {
  test(`sameRange on ${Kind.name}: -0 matches 0, and a NaN matches nothing`, () => {
    assert.equal(sameRange(Kind.of(-0), Kind.of(0), 1), true)
    const nan = Kind.of(NaN)
    assert.equal(sameRange(nan, nan, 1), false)
  })
}

test('sameRange of two kinds compares their numbers: an Int32Array against a plain list, a float against a double', () => {
  assert.equal(sameRange(Int32Array.of(1, 2), [1, 2], 2), true)
  assert.equal(sameRange(Int32Array.of(1, 2), [1, 3], 2), false)
  assert.equal(sameRange(Float32Array.of(1.5), Float64Array.of(1.5), 1), true)
  assert.equal(sameRange(Float32Array.of(1.1), Float64Array.of(1.1), 1), false)
})

test('sameLinearNear: the 3×3 within a float of its largest number, the translation and last row aside', () => {
  const a = [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 5, 6, 7, 1]
  const at = (i: number, value: number) => a.map((held, k) => (k === i ? value : held))
  assert.ok(sameLinearNear(a, at(5, 2 + 1e-6)), 'a float off, at a scale of 2')
  assert.ok(!sameLinearNear(a, at(4, 0.01)), 'a shear lost')
  assert.ok(!sameLinearNear(a, at(8, 1e-5)), 'the third column read too')
  for (const i of [3, 7, 12, 15]) assert.ok(sameLinearNear(a, at(i, 9)), `${i} aside`)
  assert.ok(!sameLinearNear(a, at(10, NaN)), 'a NaN agrees with nothing')
})
