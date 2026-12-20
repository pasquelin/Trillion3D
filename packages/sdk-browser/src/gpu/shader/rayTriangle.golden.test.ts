// The shader's ray–triangle hit (`rayTriangleHit`, `packages/math/src/wgsl/geometry.ts`), its
// shipped text run in JavaScript, against the Rust twin's distances and weights in
// `packages/math/golden/ray_triangle.json`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { rayTriangleHit, triangleRay } from '../../../../math/src/wgsl/geometry.ts'
import { eachGolden } from '../../../../math/src/golden.fixture.ts'

const run = shaderRun<Record<string, (...args: never[]) => never>>(
  wgslModule(triangleRay, rayTriangleHit),
  ['triangleRay', 'rayTriangleHit'],
  {},
) as unknown as Record<string, (...args: unknown[]) => number[]>

/** The shader's hit of a golden case, the cases it can state alone: its range opens at 1e-4, and a
 *  NaN or an infinity has no stated outcome on a GPU. */
const hitOf = (v: number[]) =>
  v[15] !== 1e-4 || !v.every(Number.isFinite)
    ? null
    : run.rayTriangleHit(
        run.triangleRay(v.slice(0, 3), v.slice(3, 6)),
        v.slice(6, 9),
        v.slice(9, 12),
        v.slice(12, 15),
        v[16],
      )

test('the shader’s ray–triangle hit is the Rust twin’s, on the cases it can state', () => {
  let hits = 0,
    misses = 0
  eachGolden('ray_triangle', 'ray_triangle', (v, out, line) => {
    const hit = hitOf(v)
    if (!hit) return
    if (out.length) {
      assert.ok(Math.abs(hit[0]! - out[0]!) <= 1e-9 * Math.max(1, Math.abs(out[0]!)), line)
      hits++
    } else {
      assert.equal(hit[0], v[16], line)
      misses++
    }
  })
  assert.ok(hits > 20 && misses > 20, `${hits} hits, ${misses} misses`)
})

test('the weights of the shader’s hit are the Rust twin’s, within 1e-6', () => {
  let hits = 0
  eachGolden('ray_triangle', 'ray_triangle_weights', (v, out, line) => {
    const hit = hitOf(v)
    if (!hit || !out.length) return
    // The shader keeps the sides undivided: its weights are them over their sum (`rayHitWeights`).
    const [wb, wc] = [hit[1]! / hit[3]!, hit[2]! / hit[3]!]
    assert.ok(Math.abs(wb - out[0]!) < 1e-6 && Math.abs(wc - out[1]!) < 1e-6, line)
    hits++
  })
  assert.ok(hits > 20, `${hits} hits`)
})
