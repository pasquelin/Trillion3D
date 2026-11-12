import type { NumberSink } from '../matrix/matrix4.ts'

/**
 * A POINT OR A DIRECTION TAKEN BY A COLUMN-MAJOR 4×4 MATRIX, READ FROM AN ARRAY AND WRITTEN TO ONE:
 * the forms a frame's path calls. `transformAffinePoint` and `transformDirectionRow` take the
 * vector as three numbers and hand each row back as one, and V8 boxes every number a call it does
 * not inline takes or returns; these read the three where they lie and write the three where they
 * go, so no number crosses a call. Each row is summed as `transformPointRowOf` and
 * `transformDirectionRowOf` sum it — the same terms in the same order, so the same bits for every
 * input (`transformFrom.test.ts`) —, and the three are read before the first write: `out` may be
 * `p`.
 */

/** The vector at `p[pAt]` taken by `m` into `out` at `outAt`: its translation added last where it
 *  is a `point`, as `transformPointRowOf` adds it, none for a direction. */
function transformFrom(
  out: NumberSink,
  outAt: number,
  m: ArrayLike<number>,
  p: ArrayLike<number>,
  pAt: number,
  point: boolean,
) {
  const x = p[pAt],
    y = p[pAt + 1],
    z = p[pAt + 2]
  const ox = m[0] * x + m[4] * y + m[8] * z,
    oy = m[1] * x + m[5] * y + m[9] * z,
    oz = m[2] * x + m[6] * y + m[10] * z
  out[outAt] = point ? ox + m[12] : ox
  out[outAt + 1] = point ? oy + m[13] : oy
  out[outAt + 2] = point ? oz + m[14] : oz
}

/** `transformAffinePoint(out, m, p[pAt], p[pAt + 1], p[pAt + 2], outAt)`, its bits for every
 *  input: `M · (x, y, z, 1)` without a divide. */
export const transformAffinePointFrom = (
  out: NumberSink,
  outAt: number,
  m: ArrayLike<number>,
  p: ArrayLike<number>,
  pAt: number,
) => transformFrom(out, outAt, m, p, pAt, true)

/** The three `transformDirectionRow(m, row, p[pAt], p[pAt + 1], p[pAt + 2])` into `out` at
 *  `outAt`, their bits for every input: `M · (x, y, z, 0)`, the translation left out and the
 *  length kept. */
export const transformDirectionFrom = (
  out: NumberSink,
  outAt: number,
  m: ArrayLike<number>,
  p: ArrayLike<number>,
  pAt: number,
) => transformFrom(out, outAt, m, p, pAt, false)
