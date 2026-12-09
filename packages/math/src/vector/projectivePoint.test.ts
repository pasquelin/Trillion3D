import assert from 'node:assert/strict'
import test from 'node:test'
import { transformPointRow, transformProjectivePoint } from './vector.ts'

test('transformProjectivePoint: each row of M · (x, y, z, 1) divided by the fourth, at the offset given', () => {
  // A perspective-like matrix: w = 2·z + 1.
  const m = [2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 1, 2, 1, -1, 4, 1]
  const out = new Float64Array(5)
  assert.equal(transformProjectivePoint(out, m, 1, 2, 3, 1), out)
  const w = transformPointRow(m, 3, 1, 2, 3)
  assert.equal(w, 7)
  assert.deepEqual(
    [...out],
    [0, transformPointRow(m, 0, 1, 2, 3) / w, transformPointRow(m, 1, 1, 2, 3) / w, 1, 0],
  )
  assert.deepEqual(transformProjectivePoint([0, 0, 0], m, 0, 0, 0), [1, -1, 4])
})
