import assert from 'node:assert/strict'
import test from 'node:test'
import {
  cross2,
  crossVector3,
  distanceSqVector3,
  distanceVector3,
  dotScalar3,
  dotVector3,
  length2,
  length3,
  normalizeVector2,
  normalizeVector3,
  circlePoint,
  orient2,
  plainLength2,
  plainLength3,
  subVector3,
  writeCrossVector3,
  writeDividedVector3,
  writeDividedVector3From,
  writeNormalizedVector3,
  writeVector3,
} from './vector.ts'
import { cross, subtract } from './vectorTuple.ts'
import { assertBits } from '../float/bits.fixture.ts'
import { hypot3 } from '../float/hypot.ts'

const bitsOf = (value: number) => new BigUint64Array(Float64Array.of(value).buffer)[0]

test('length3: Pythagorean quadruples are exact, a zero is +0 and a NaN stays NaN', () => {
  assert.equal(length3(3, 4, 12), 13)
  assert.equal(length3(1, 2, 2), 3)
  assert.equal(length3(-3, 4, -12), 13)
  assert.ok(Object.is(length3(-0, 0, -0), 0))
  assert.ok(Number.isNaN(length3(NaN, 1, 0)))
})

test('length3 is the plain root of the squares summed left to right, not Math.hypot', () => {
  // The triple of `packages/math/rust/src/scalar/js/tests.rs`: `Math.hypot` rounds to …ac11, the plain
  // root one bit higher.
  const x = 0.4471859335899353,
    y = -0.1211518868803978,
    z = 0.4516414701938629
  assert.equal(bitsOf(hypot3(x, y, z)), 0x3fe4b46054c7ac11n)
  assert.equal(bitsOf(length3(x, y, z)), 0x3fe4b46054c7ac12n)
})

test("plainLength2 is plainLength3 in the plane: the band's bits, Infinity and 0 outside it", () => {
  assert.equal(
    bitsOf(plainLength2(0.4471859335899353, -0.1211518868803978)),
    bitsOf(length2(0.4471859335899353, -0.1211518868803978)),
  )
  assert.equal(plainLength2(3, 4), plainLength3(3, 4, 0))
  assert.equal(plainLength2(1e155, 0), Infinity)
  assert.equal(plainLength2(1e-170, 0), 0)
})

test('circlePoint writes radius·cos and radius·sin at the offset, leaving the rest', () => {
  const out = [7, 0, 0, 7]
  assert.equal(circlePoint(out, 2, 0.7, 1), out)
  assert.deepEqual(out, [7, 2 * Math.cos(0.7), 2 * Math.sin(0.7), 7])
})

test("plainLength3 is the Rust twins' root: the band's bits, Infinity and 0 outside it", () => {
  const x = 0.4471859335899353,
    y = -0.1211518868803978,
    z = 0.4516414701938629
  assert.equal(bitsOf(plainLength3(x, y, z)), bitsOf(length3(x, y, z)))
  // Past the band the squares overflow, below it they underflow: `dot(a, a).sqrt()` in Rust.
  assert.equal(plainLength3(1e155, 0, 0), Infinity)
  assert.equal(length3(1e155, 0, 0), 1e155)
  assert.equal(plainLength3(1e-170, 0, 0), 0)
  assert.equal(length3(1e-170, 0, 0), 1e-170)
})

test("dotScalar3 sums dotVector3's terms in its order", () => {
  const a = [0.1, 1e16, -1e16],
    b = [3, 1, 1]
  // Left to right, 1e16 + (−1e16) cancels after 0.1·3: the terms' order shows in the last bits.
  assert.equal(dotScalar3(a[0], a[1], a[2], b[0], b[1], b[2]), dotVector3(a, b))
  assert.equal(dotScalar3(a[0], a[1], a[2], b[0], b[1], b[2]), 0)
  assert.equal(dotScalar3(1, 2, 3, 4, 5, 6), 32)
})

test('length2: Pythagorean triples are exact, a signed zero gives +0', () => {
  assert.equal(length2(3, 4), 5)
  assert.equal(length2(5, 12), 13)
  assert.ok(Object.is(length2(-0, 0), 0))
})

test('distanceSqVector3 and distanceVector3 read each point at its offset', () => {
  assert.equal(distanceSqVector3([1, 2, 3], [4, 6, 15]), 169)
  assert.equal(distanceVector3([1, 2, 3], [4, 6, 15]), 13)
  const a = [9, 9, 1, 2, 3],
    b = [9, 4, 6, 15]
  assert.equal(distanceSqVector3(a, b, 2, 1), 169)
  assert.equal(distanceVector3(a, b, 2, 1), 13)
  // `b − a` and `a − b` square to the same terms.
  assert.equal(distanceVector3(b, a, 1, 2), 13)
})

test('normalizeVector3: a quadruple scales to its exact thirds, zero stays zero, the offset holds', () => {
  const v = Float64Array.of(7, 1, 2, 2)
  normalizeVector3(v, 1)
  assert.deepEqual([...v], [7, 1 / 3, 2 / 3, 2 / 3])
  const zero = Float64Array.of(0, -0, 0)
  normalizeVector3(zero)
  assert.ok(Object.is(zero[0], 0) && Object.is(zero[1], -0) && Object.is(zero[2], 0))
})

test('normalizeVector2: axis vectors become unit, zero stays, (3, 4) within an ulp of (0.6, 0.8)', () => {
  const v = Float64Array.of(0, 5)
  normalizeVector2(v)
  assert.deepEqual([...v], [0, 1])
  v.set([-2, 0])
  normalizeVector2(v)
  assert.deepEqual([...v], [-1, 0])
  v.set([0, 0])
  normalizeVector2(v)
  assert.deepEqual([...v], [0, 0])
  const off = Float64Array.of(1, 3, 4)
  normalizeVector2(off, 1)
  assert.equal(off[0], 1)
  assert.ok(Math.abs(off[1] - 0.6) <= Number.EPSILON * 0.6, String(off[1]))
  assert.ok(Math.abs(off[2] - 0.8) <= Number.EPSILON * 0.8, String(off[2]))
})

test('cross2 is the z of the 3D cross product, ax·by − ay·bx', () => {
  assert.equal(cross2(1, 0, 0, 1), 1)
  assert.equal(cross2(0, 1, 1, 0), -1)
  assert.equal(cross2(2, 3, 4, 6), 0)
})

test('orient2 is cross2 of b − a and (x, y) − a: positive left of a → b, zero on the line', () => {
  assert.equal(orient2([1, 1], [3, 1], 2, 2), 2)
  assert.equal(orient2([1, 1], [3, 1], 2, 0), -2)
  assert.equal(orient2([1, 1], [3, 1], 5, 1), 0)
  assert.equal(orient2(Float64Array.of(0, 0), [0, 2], 1, 1), -2)
})

/** One vector in each kind of array the kernels are called with, and the numbers it holds. */
const inEachKind = (v: number[]): ArrayLike<number>[] => {
  const holey = new Array<number>(v.length)
  const tagged = new Array<unknown>(v.length)
  tagged[0] = {}
  v.forEach((x, i) => {
    holey[i] = x
    tagged[i] = x
  })
  return [
    Float64Array.from(v),
    Array.from(v),
    holey,
    tagged as number[],
    { ...v, length: v.length },
  ]
}

test('the kernels leave the same bits on every kind of array, their two copies of a line alike', () => {
  const a = [1.5, -0, 1e300, 0.1, NaN],
    b = [-0, 2.5, 1e-300, 0.2, 3]
  for (const x of inEachKind(a))
    for (const y of inEachKind(b)) {
      assert.ok(Object.is(dotVector3(x, y), 1.5 * -0 + -0 * 2.5 + 1e300 * 1e-300))
      assert.ok(Object.is(dotVector3(x, y, 2, 3), 1e300 * 0.2 + 0.1 * 3 + NaN))
      const crossed = new Float64Array(3)
      crossVector3(crossed, x, y)
      assertBits(crossed, [
        -0 * 1e-300 - 1e300 * 2.5,
        1e300 * -0 - 1.5 * 1e-300,
        1.5 * 2.5 - -0 * -0,
      ])
      const difference = new Float64Array(3)
      subVector3(difference, x, y)
      assertBits(difference, [1.5 - -0, -0 - 2.5, 1e300 - 1e-300])
    }
  // Into a plain list and a typed array: single precision rounds, a list does not.
  for (const out of [[0, 0, 0, 0], new Float64Array(4)]) {
    writeVector3(out, 1, 0.1, -0, NaN)
    assertBits(out, [0, 0.1, -0, NaN])
    writeCrossVector3(out, 1, 1, 2, 3, 4, 5, 6)
    assertBits(out, [0, 2 * 6 - 3 * 5, 3 * 4 - 1 * 6, 1 * 5 - 2 * 4])
    writeNormalizedVector3(out, 1, 0, 3, 4)
    assertBits(out, [0, 0, 3 * (1 / 5), 4 * (1 / 5)])
    writeNormalizedVector3(out, 1, 1, 0, -0)
    assertBits(out, [0, 1, 0, -0])
  }
  const single = new Float32Array(3)
  writeVector3(single, 0, 0.1, 0.2, 0.3)
  assertBits(single, [Math.fround(0.1), Math.fround(0.2), Math.fround(0.3)])
})

test('a kernel on one array as output and operand reads as it writes, on every kind', () => {
  for (const make of [Float64Array.from.bind(Float64Array), (v: number[]) => Array.from(v)]) {
    const a = make([1, 2, 3]),
      b = make([4, 5, 6])
    crossVector3(a, a, b)
    assertBits(a, [-3, 6, -3])
    const c = make([1, 2, 3])
    subVector3(c, c, c)
    assertBits(c, [0, 0, 0])
    const d = make([3, 4, 0, 9])
    normalizeVector3(d)
    assertBits(d, [3 * (1 / 5), 4 * (1 / 5), 0, 9])
    const e = make([9, 3, 4, 0])
    normalizeVector3(e, 1)
    assertBits(e, [9, 3 * (1 / 5), 4 * (1 / 5), 0])
  }
})

test("the fresh tuples hold subVector3's and crossVector3's bits, on every kind", () => {
  const a = [1.5, -0, 1e300],
    b = [-0, 2.5, 1e300]
  for (const x of inEachKind(a))
    for (const y of inEachKind(b)) {
      assertBits(subtract(x, y), subVector3(new Float64Array(3), a, b))
      assertBits(cross(x, y), crossVector3(new Float64Array(3), a, b))
    }
  assertBits(cross([0, 0, 1], [0, 0, 1]), crossVector3([0, 0, 0], [0, 0, 1], [0, 0, 1]))
  assertBits(subtract([NaN, 0, -0], [0, 0, 0]), [NaN, 0, -0])
})

/** Vectors down every branch of the divided write: unit (its square sum exactly 1), plain, below
 *  the length rule's band, past it, zero, of −0s, with a NaN, with an infinity. */
const DIVIDED = [
  [0, 0, 1],
  [1.5, -2.25, 3.125],
  [1e-160, 2e-160, -3e-160],
  [1e200, -2e200, 3e200],
  [0, 0, 0],
  [-0, 0, -0],
  [Number.NaN, 1, 2],
  [Number.POSITIVE_INFINITY, 1, -2],
]

test('the divided write read from an array writes, bit for bit, what the one handed its numbers writes', () => {
  // Every bit, a NaN's sign among them.
  const bits = (a: Float64Array) => Array.from(new BigUint64Array(a.buffer))
  for (const vector of DIVIDED)
    for (const negated of [false, true]) {
      const v = Float64Array.from([7, ...vector, 7]),
        [x, y, z] = [v[1], v[2], v[3]],
        what = `${vector}${negated ? ', negated' : ''}`
      const want = new Float64Array(6),
        got = new Float64Array(6)
      if (negated) writeDividedVector3(want, 2, -x, -y, -z)
      else writeDividedVector3(want, 2, x, y, z)
      writeDividedVector3From(got, 2, v, 1, negated)
      assert.deepEqual(bits(got), bits(want), what)
      // Written over the vector it reads.
      const read = Float64Array.from(v),
        wanted = Float64Array.from(v)
      writeDividedVector3From(read, 1, read, 1, negated)
      if (negated) writeDividedVector3(wanted, 1, -x, -y, -z)
      else writeDividedVector3(wanted, 1, x, y, z)
      assert.deepEqual(bits(read), bits(wanted), `${what}, in place`)
    }
})
