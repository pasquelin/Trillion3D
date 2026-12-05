// cubic.ts: Cardano's roots into the caller's array, and the root a weighted tangent's time takes.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { solveCubic, unitRoot } from './cubic.ts'

const roots = new Float64Array(3)
const solve = (c0: number, c1: number, c2: number, c3: number) => {
  const count = solveCubic(new Float64Array([c0, c1, c2, c3]), roots)
  return [...roots.subarray(0, count)].sort((a, b) => a - b)
}
const near = (actual: number[], expected: number[]) => {
  assert.equal(actual.length, expected.length)
  actual.forEach((x, i) => assert.ok(Math.abs(x - expected[i]) < 1e-9, `${x} ≠ ${expected[i]}`))
}

test('solveCubic: three, one, a double and a triple root', () => {
  // (x − 0.2)(x − 0.5)(x − 0.9)
  near(solve(-0.09, 0.73, -1.6, 1), [0.2, 0.5, 0.9])
  // x³ + x + 2 = (x + 1)(x² − x + 2)
  near(solve(2, 1, 0, 1), [-1])
  // (x − 1)²(x + 2)
  near(solve(2, -3, 0, 1), [-2, 1])
  // (x − 0.5)³
  near(solve(-0.125, 0.75, -1.5, 1), [0.5])
})

test('unitRoot: the only root as it is, else the greatest in [0, 1] to the tolerance, else 0', () => {
  assert.equal(unitRoot(Float64Array.of(-3), 1), -3)
  assert.equal(unitRoot(Float64Array.of(0.2, 0.9, 0.5), 3), 0.9)
  assert.equal(unitRoot(Float64Array.of(-2, 1 + 1e-9, 0.5), 3), 1 + 1e-9)
  assert.equal(unitRoot(Float64Array.of(-1e-9, 0.3), 2), 0.3)
  assert.equal(unitRoot(Float64Array.of(-1, 2), 2), 0)
  // Only the first `count` are read.
  assert.equal(unitRoot(Float64Array.of(0.1, 0.4, 0.8), 2), 0.4)
})
