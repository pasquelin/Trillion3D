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

/** The exposure curve's own solver before it took `solveCubic`: the same steps, its products
 *  grouped from the left (`((−⅓·a)·a)`, `((2/27·a)·a)·a`), so its last bits may differ. */
function exposureSolverBefore(c: readonly number[]) {
  const SMALL = 1e-8
  const cbrt = (x: number) => (x > 0 ? x ** (1 / 3) : x < 0 ? -((-x) ** (1 / 3)) : 0)
  const denominator = c[3] !== 0 ? c[3] : SMALL * SMALL
  const a = c[2] / denominator
  const b = c[1] / denominator
  const d = c[0] / denominator
  const p = (1 / 3) * ((-1 / 3) * a * a + b)
  const q = (1 / 2) * ((2 / 27) * a * a * a - (1 / 3) * a * b + d)
  const cubeOfP = p * p * p
  const discriminant = q * q + cubeOfP
  let found: number[]
  if (Math.abs(discriminant) <= SMALL) {
    const u = cbrt(-q)
    found = Math.abs(q) <= SMALL ? [0] : [2 * u, -u]
  } else if (discriminant < 0) {
    const phi = (1 / 3) * Math.acos(-q / Math.sqrt(-cubeOfP))
    const t = 2 * Math.sqrt(-p)
    found = [t * Math.cos(phi), -t * Math.cos(phi + Math.PI / 3), -t * Math.cos(phi - Math.PI / 3)]
  } else {
    const root = Math.sqrt(discriminant)
    found = [cbrt(root - q) - cbrt(root + q)]
  }
  return Float64Array.from(found, (root) => root - (1 / 3) * a)
}

test("the weighted exposure segment's time: within 2.5e-7 of the exposure's former solver", () => {
  // The cubic of a weighted segment: handles' times n1 ≥ 0 and n2 ≤ 1 as shares of the segment
  // (`weightedBetween`, `exposureCurveEval.ts`), the share `alpha` sought in [0, 1].
  const coefficients = new Float64Array(4)
  let worst = 0
  for (let i = 0; i <= 60; i++)
    for (let j = 0; j <= 60; j++)
      for (let k = 0; k <= 20; k++) {
        const n1 = (i / 60) * 1.5,
          n2 = (j / 60) * 1.5 - 0.5,
          alpha = k / 20
        const e = n1,
          f = n2 - n1,
          g = 1 - n2,
          h = f - e
        coefficients.set([-alpha, 3 * e, 3 * h, g - f - h])
        const before = exposureSolverBefore(coefficients)
        const was = unitRoot(before, before.length)
        const now = unitRoot(roots, solveCubic(coefficients, roots))
        worst = Math.max(worst, Math.abs(now - was))
      }
  assert.ok(worst <= 2.5e-7, `the time moved by ${worst}`)
})
