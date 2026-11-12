// The matrix at the render origin (`renderOrigin.ts`): `m · T(origin)` summed from the arrays where
// the matrix and the origin lie keeps the bits of the column `transformHomogeneousPoint` writes from
// the origin handed as numbers — in doubles and in singles, from an offset, written over `m`.
import test from 'node:test'
import { matrixAtRenderOrigin } from './renderOrigin.ts'
import { copyMatrix4 } from '../matrix/matrix4.ts'
import { transformHomogeneousPoint } from '../vector/vector.ts'
import { assertBits } from '../float/bits.fixture.ts'
import { HALTON_SWEEP, haltonSpan } from '../sequence/sweep.fixture.ts'

/** `m · T(origin)` into `out` at `at` by the point form: the matrix copied, its last column the
 *  point `origin` taken by `m`, handed as three numbers. */
function byPoint(out: Float32Array | Float64Array, m: ArrayLike<number>, origin: number[], at = 0) {
  copyMatrix4(out, m, at)
  transformHomogeneousPoint(out, m, origin[0], origin[1], origin[2], at + 12)
  return out
}

const BASES = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67]

/** A reversed-depth perspective, ten kilometres of an origin, a NaN, minus zeros, an infinity. */
const CASES: [number[], number[]][] = [
  [
    [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, -1, 0, 0, 0.1, 0],
    [1.5, 2.25, -3],
  ],
  [
    [0.8, 0, -0.6, -0.6, 0, 1, 0, 0, 0.6, 0, 0.8, 0.8, -8000, -1.5, 6000, 6000.1],
    [1e4, 0, 1e4],
  ],
  [new Array(16).fill(NaN), [0.25, 0, 0]],
  [
    [-0, 0, -0, 0, 0, -0, 0, -0, -0, -0, -0, -0, 0, 0, -0, -0],
    [-0, 0, -0],
  ],
  [
    [Infinity, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    [0, 1, 2],
  ],
]

test('the matrix at the render origin keeps the bits of the point taken by it, however written', () => {
  const swept = Array.from({ length: HALTON_SWEEP }, (_, i): [number[], number[]] => {
    const values = BASES.map((base) => haltonSpan(i + 1, base, -4, 4))
    return [values.slice(0, 16), values.slice(16)]
  })
  for (const [at, [m, origin]] of [...CASES, ...swept].entries()) {
    for (const width of [Float64Array, Float32Array]) {
      const got = matrixAtRenderOrigin(new width(20), m, origin, 4)
      assertBits(got, byPoint(new width(20), m, origin, 4), `matrix ${at}, ${width.name}`)
    }
    const over = Float64Array.from(m)
    matrixAtRenderOrigin(over, over, origin)
    assertBits(over, byPoint(new Float64Array(16), m, origin), `matrix ${at}, written over it`)
  }
})
