// A point and a direction taken by a matrix, read from an array and written to one: the bits of
// `transformAffinePoint` and of `transformDirectionRow` for every input — unit, scaled, mirrored,
// sheared, far, tiny, a rounding whose order shows, −0, NaN, an infinity —, written over the vector
// they read too.
import test from 'node:test'
import { assertBits } from '../float/bits.fixture.ts'
import { transformAffinePoint, transformDirectionRow } from './vector.ts'
import { transformAffinePointFrom, transformDirectionFrom } from './transformFrom.ts'

/** A column-major matrix of the 3×3 `rows` (row after row) and the translation `t`. */
const matrix = (rows: number[], t: number[]) => [
  ...[rows[0], rows[3], rows[6], 0],
  ...[rows[1], rows[4], rows[7], 0],
  ...[rows[2], rows[5], rows[8], 0],
  ...[t[0], t[1], t[2], 1],
]

const MATRICES = [
  matrix([1, 0, 0, 0, 1, 0, 0, 0, 1], [0, 0, 0]),
  matrix([2, 0, 0, 0, 4, 0, 0, 0, 0.5], [20, -3, 0.1]),
  matrix([-1, 0, 0, 0, 1, 0, 0, 0, 1], [-0, 0, -0]),
  matrix([0.8, -0.6, 0.3, 0.6, 0.8, -0.1, 0.25, 0.5, 0.75], [1e7 + 0.3, -2e7, 3.5]),
  matrix([1e-300, 0, 0, 0, 1e300, 0, 0, 0, 5e-324], [1e-310, 1e308, -1e308]),
  // Each row's sum rounds where its order shows: (1 + 2^53) − 2^53 is 0, 1 + (2^53 − 2^53) is 1.
  matrix([1, 1, 1, 1, 1, 1, 1, 1, 1], [1, -1, 0.5]),
  matrix([Number.NaN, 0, 0, 0, 1, 0, 0, 0, 1], [0, Number.POSITIVE_INFINITY, 0]),
  matrix([-0, 0, -0, 0, -0, 0, -0, 0, -0], [-0, -0, -0]),
]

const POINTS = [
  [0, 0, 0],
  [-0, -0, -0],
  [1.5, -2.25, 3.125],
  [1, 2 ** 53, -(2 ** 53)],
  [1e-160, 2e-160, -3e-160],
  [1e200, -2e200, 3e200],
  [0.1, 0.2, 0.3],
  [Number.NaN, 1, 2],
  [Number.POSITIVE_INFINITY, 1, -2],
]

test('a point and a direction read from an array are written with the bits of the forms handed numbers', () => {
  for (const m of MATRICES)
    for (const point of POINTS) {
      const what = `${m} · ${point}`,
        p = new Float64Array(5).fill(7),
        [x, y, z] = point
      p.set(point, 1)
      const placed = transformAffinePoint(new Float64Array(3), m, x, y, z)
      const turned = [0, 1, 2].map((row) => transformDirectionRow(m, row, x, y, z))
      const got = new Float64Array(5)
      transformAffinePointFrom(got, 1, m, p, 1)
      assertBits(got.subarray(1, 4), placed, `${what}, a point`)
      transformDirectionFrom(got, 2, m, p, 1)
      assertBits(got.subarray(2, 5), turned, `${what}, a direction`)
      // Written over the vector it reads.
      const over = Float64Array.from(p)
      transformAffinePointFrom(over, 1, m, over, 1)
      assertBits(over.subarray(1, 4), placed, `${what}, a point in place`)
      over.set(point, 1)
      transformDirectionFrom(over, 1, m, over, 1)
      assertBits(over.subarray(1, 4), turned, `${what}, a direction in place`)
    }
})
