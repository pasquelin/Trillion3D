import assert from 'node:assert/strict'
import test from 'node:test'
import {
  clipPlanesFromMatrix,
  frustumContainsPoint,
  frustumExcludesSphere,
  frustumFarPlane,
  frustumPlanesFromMatrix,
} from './frustum.ts'
import { HALTON_SWEEP, haltonSpan } from '../../sequence/sweep.fixture.ts'
import { assertBits } from '../../float/bits.fixture.ts'
import { length3 } from '../../vector/vector.ts'

/** The six inward planes of the cube |x|, |y|, |z| ≤ 1, each `a, b, c, d`. */
const CUBE = [-1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 1, 0, -1, 0, 1, 0, 0, 1, 1, 0, 0, -1, 1]

test('frustumContainsPoint: the centre and a face inside, a point past a face outside', () => {
  assert.equal(frustumContainsPoint(CUBE, 0, 0, 0), true)
  assert.equal(frustumContainsPoint(CUBE, 1, 0, 0), true)
  assert.equal(frustumContainsPoint(CUBE, 1.5, 0, 0), false)
  assert.equal(frustumContainsPoint(CUBE, 0, 0, -1.01), false)
})

test('frustumPlanesFromMatrix: unit normals, a scaled clip matrix gives the same planes', () => {
  // Clip x = 3·x, y = 4·y, z = 12·z, w = 13: the x planes have normal ±3 and offset 13 before the
  // division by 3, the z plane at slot 16 has normal (0, 0, 12): one division each, exact here.
  const m = new Float64Array(16)
  m[0] = 3
  m[5] = 4
  m[10] = 12
  m[15] = 13
  const planes = new Float64Array(24)
  frustumPlanesFromMatrix(planes, m)
  assert.deepEqual([...planes.subarray(0, 4)], [-1, 0, 0, 13 / 3])
  assert.deepEqual([...planes.subarray(8, 12)], [0, 1, 0, 13 / 4])
  assert.deepEqual([...planes.subarray(16, 20)], [0, 0, 1, 0])
  assert.equal(frustumContainsPoint(planes, 13 / 3, 0, 0.5), true)
  assert.equal(frustumContainsPoint(planes, 0, 0, -0.1), false)
})

test('frustumPlanesFromMatrix: a bound the matrix does not have is the plane every point passes', () => {
  // An infinite far plane: the z row is (0, 0, 0, near), a zero normal. Stored (0, 0, 0, 1), not NaN:
  // no reader needs a special case, and a matrix of NaN still gives NaN planes.
  const m = new Float64Array(16)
  m[0] = 1
  m[5] = 1
  m[11] = -1 // clip w = −z
  m[14] = 0.1 // clip z = near, whatever the distance
  const planes = new Float64Array(24)
  frustumPlanesFromMatrix(planes, m)
  assert.deepEqual([...planes.subarray(16, 20)], [0, 0, 0, 1])
  const bad = new Float64Array(16).fill(NaN)
  frustumPlanesFromMatrix(planes, bad)
  assert.ok(planes.every(Number.isNaN))
})

test('the plane distance is signed and read at each plane: 1 − x to the face x = 1', () => {
  // Slot 0 of the cube is x = 1 facing −x; slot 20, z = −1 facing +z, is 1 + z away.
  assert.equal(frustumExcludesSphere(CUBE, 2.75, 0.5, -0.5, 1.75), false, 'at 1.75, touching')
  assert.equal(frustumExcludesSphere(CUBE, 2.75, 0, 0, 1.5), true, 'past it by 0.25')
  assert.equal(frustumExcludesSphere(CUBE, 0, 0, -3, 2), false, 'at 2 behind z = −1, touching')
  assert.equal(frustumExcludesSphere(CUBE, 0, 0, -3, 1.75), true)
})

test('frustumExcludesSphere: past a face by more than its radius, and the light-reach loop', () => {
  assert.equal(frustumExcludesSphere(CUBE, 3, 0, 0, 1.5), true)
  assert.equal(frustumExcludesSphere(CUBE, 3, 0, 0, 2), false, 'touching the face')
  assert.equal(frustumExcludesSphere(CUBE, 0, 0, 0, 0), false)
  assert.equal(frustumExcludesSphere(CUBE, NaN, 0, 0, 1), false, 'a NaN keeps the sphere')
  const old = (x: number, y: number, z: number, reach: number) => {
    for (let p = 0; p < 24; p += 4)
      if (CUBE[p] * x + CUBE[p + 1] * y + CUBE[p + 2] * z + CUBE[p + 3] < -reach) return true
    return false
  }
  for (let i = 1; i <= HALTON_SWEEP; i++) {
    const x = haltonSpan(i, 2, -4, 4),
      y = haltonSpan(i, 3, -4, 4),
      z = haltonSpan(i, 5, -4, 4),
      reach = haltonSpan(i, 7, 0, 2)
    assert.equal(frustumExcludesSphere(CUBE, x, y, z, reach), old(x, y, z, reach), `${i}`)
    assert.equal(
      frustumContainsPoint(CUBE, x, y, z),
      !frustumExcludesSphere(CUBE, x, y, z, 0) &&
        Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) <= 1,
      `${i}`,
    )
  }
})

test('frustumFarPlane writes the view’s depth row moved by the distance at its offset, unit where asked, in both widths', () => {
  // The depth row (3, 0, 4, 5), a far plane at 7: (3, 0, 4, 12), of normal length 5.
  const view = [1, 0, 3, 0, 0, 1, 0, 0, 0, 0, 4, 0, 0, 0, 5, 1],
    plane = [3, 0, 4, 12]
  for (const width of [Float64Array, Float32Array]) {
    const raw = new width(24).fill(9),
      unit = new width(24).fill(9)
    frustumFarPlane(raw, 16, view, 7, false)
    frustumFarPlane(unit, 16, view, 7, true)
    const around = (p: number[]) => {
      const expected = new width(24).fill(9)
      expected.set(p, 16)
      return expected
    }
    assertBits(raw, around(plane), `${width.name}, as it is`)
    assertBits(unit, around(plane.map((x) => x * (1 / 5))), `${width.name}, unit`)
    frustumFarPlane(raw, 16, view, Infinity, false)
    assertBits(raw, around(plane), `${width.name}, an unbounded far plane writes nothing`)
  }
})

test('a NaN or zero projection matrix yields NaN or infinite planes, without throwing', () => {
  for (const m of [new Array(16).fill(NaN), new Array(16).fill(0)]) {
    const output = new Float64Array(24)
    assert.doesNotThrow(() => frustumPlanesFromMatrix(output, m))
    assert.doesNotThrow(() => clipPlanesFromMatrix(output, m))
  }
})

/** The planes of `m` into `out` as `length3` gives each its length — its components handed to it as
 *  numbers —: the raw planes in doubles, one division, then four products. */
function planesByLength3(out: Float32Array | Float64Array, m: ArrayLike<number>) {
  const raw = new Float64Array(24)
  clipPlanesFromMatrix(raw, m)
  for (let at = 0; at < 24; at += 4) {
    const [a, b, c, d] = raw.subarray(at, at + 4),
      length = length3(a, b, c),
      reciprocal = 1 / length
    out.set(length === 0 ? [0, 0, 0, 1] : [a, b, c, d].map((x) => x * reciprocal), at)
  }
  return out
}

/** A perspective of reversed depth to a far plane, an orthographic box, one of infinite far plane,
 *  a view ten kilometres out, a matrix of no bound, of NaN, of minus zeros, of components past
 *  either end of the length rule's band. */
const MATRICES = [
  [1.2071067811865475, 0, 0, 0, 0, 2.414213562373095, 0, 0, 0, 0, 1e-4, -1, 0, 0, 0.10001, 0],
  [0.1, 0, 0, 0, 0, 0.0625, 0, 0, 0, 0, -0.001, 0, -0.25, 0.5, 0.5, 1],
  [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, -1, 0, 0, 0.1, 0],
  [0.8, 0, -0.6, -0.6, 0, 1, 0, 0, 0.6, 0, 0.8, 0.8, -8000, -1.5, 6000, 6000.1],
  new Array(16).fill(0),
  new Array(16).fill(NaN),
  [-0, 0, -0, 0, 0, -0, 0, -0, -0, -0, -0, -0, 0, 0, 0.1, -0],
  [1e-160, 0, 0, 0, 0, 3e-160, 0, 0, 0, 0, 0, -2e-160, 0, 0, 1e-161, 0],
  [1e160, 0, 0, 0, 0, 3e160, 0, 0, 0, 0, 0, -2e160, 0, 0, 1e159, 0],
  [Infinity, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, -1, 0, 0, 0.1, 0],
]
const BASES = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53]

test('frustumPlanesFromMatrix keeps the bits of each plane made unit by length3, in both widths', () => {
  const swept = Array.from({ length: HALTON_SWEEP }, (_, i) =>
    BASES.map((base) => haltonSpan(i + 1, base, -4, 4)),
  )
  for (const [at, m] of [...MATRICES, ...swept].entries())
    for (const width of [Float64Array, Float32Array]) {
      const got = new width(24)
      frustumPlanesFromMatrix(got, m)
      assertBits(got, planesByLength3(new width(24), m), `matrix ${at}, ${width.name}`)
    }
})
