// The curve of a spline mesh: Hermite segments through the points, Catmull-Rom tangents where a
// point gives none, a share of a segment's length turned back into its parameter, and copies
// tiled along a segment as Unreal's landscape spline tiles them.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  curveDerivative,
  curvePoint,
  lengthTable,
  LENGTH_STEPS,
  parameterAt,
  resolveSegments,
} from './curve.ts'
import { tileShares } from './slices.ts'

const near = (a: ArrayLike<number>, b: ArrayLike<number>, tolerance = 1e-9) =>
  assert.ok(
    Array.from(a).every((x, i) => Math.abs(x - b[i]) <= tolerance),
    `${Array.from(a)} ≉ ${Array.from(b)}`,
  )

test('a segment starts and ends at its points, leaving and arriving along their tangents', () => {
  const [segment] = resolveSegments([
    { position: [1, 2, 3], tangent: [4, 0, -2] },
    { position: [7, -1, 5], tangent: [0, 3, 1], width: 6, roll: 0.5 },
  ])
  const out = new Float64Array(3)
  near(curvePoint(segment, 0, out), [1, 2, 3])
  near(curvePoint(segment, 1, out), [7, -1, 5])
  near(curveDerivative(segment, 0, out), [4, 0, -2])
  near(curveDerivative(segment, 1, out), [0, 3, 1])
  // Halfway, the Hermite blend: (p0 + p1) / 2 + (m0 − m1) / 8.
  near(curvePoint(segment, 0.5, out), [4 + 0.5, 0.5 - 0.375, 4 - 0.375])
  // The derivative is the curve's own: a small step along it moves the point by it.
  const [a, b] = [
    curvePoint(segment, 0.3, new Float64Array(3)),
    curvePoint(segment, 0.3001, new Float64Array(3)),
  ]
  near(
    Array.from(a, (x, i) => (b[i] - x) / 1e-4),
    curveDerivative(segment, 0.30005, out),
    1e-6,
  )
  assert.deepEqual([segment[12], segment[13], segment[14], segment[15]], [0, 6, 0, 0.5])
})

test('a point with no tangent takes Catmull-Rom: half the step across it, the whole step at an end', () => {
  const segments = resolveSegments([
    { position: [0, 0, 0] },
    { position: [2, 0, 0] },
    { position: [2, 4, 0] },
    { position: [2, 4, 6], tangent: [1, 1, 1] },
  ])
  assert.equal(segments.length, 3)
  near(segments[0].subarray(3, 6), [2, 0, 0], 0) // first: the step to its neighbour
  near(segments[0].subarray(9, 12), [1, 2, 0], 0) // across point 1: ((2,4,0) − (0,0,0)) / 2
  near(segments[1].subarray(3, 6), [1, 2, 0], 0) // the same tangent leaves it
  near(segments[1].subarray(9, 12), [0, 2, 3], 0)
  near(segments[2].subarray(9, 12), [1, 1, 1], 0) // its own, kept
  assert.equal(resolveSegments([{ position: [0, 0, 0] }]).length, 0)
  // A last point with no tangent takes the step from the one before it.
  const [, last] = resolveSegments([
    { position: [0, 0, 0] },
    { position: [1, 0, 0] },
    { position: [1, 0, 3] },
  ])
  near(last.subarray(9, 12), [0, 0, 3], 0)
})

test('a share of the length is run at the parameter that runs it, however fast the curve goes', () => {
  // A straight segment from 0 to 10 along x that leaves slowly and arrives fast.
  const [segment] = resolveSegments([
    { position: [0, 0, 0], tangent: [2, 0, 0] },
    { position: [10, 0, 0], tangent: [20, 0, 0] },
  ])
  const table = lengthTable(segment)
  assert.ok(Math.abs(table[LENGTH_STEPS] - 10) < 1e-9, `length ${table[LENGTH_STEPS]}`)
  const out = new Float64Array(3)
  for (const share of [0, 0.1, 0.25, 0.5, 0.9, 1])
    assert.ok(
      Math.abs(curvePoint(segment, parameterAt(table, share), out)[0] - 10 * share) < 2e-3,
      `share ${share} lands at ${out[0]}`,
    )
  // The parameter itself would not: this curve is not halfway at t = 0.5.
  assert.ok(Math.abs(curvePoint(segment, 0.5, out)[0] - 5) > 0.5)
  // A quarter circle's length, by its chords.
  const r = 3,
    k = (4 / 3) * (Math.SQRT2 - 1) * r * 3
  const [arc] = resolveSegments([
    { position: [r, 0, 0], tangent: [0, 0, k] },
    { position: [0, 0, r], tangent: [-k, 0, 0] },
  ])
  assert.ok(Math.abs(lengthTable(arc)[LENGTH_STEPS] - (Math.PI * r) / 2) < 0.01)
})

test('copies are tiled as Unreal tiles them: the nearest whole number, all stretched alike', () => {
  near(
    tileShares(10, () => 3, true),
    [0, 1 / 3, 2 / 3, 1],
  )
  // 2.56 copies of 3.9 m: the third is nearer to fit than to stop, the three squeezed; 2.38 copies
  // of 4.2 m: two, stretched.
  near(
    tileShares(10, () => 3.9, true),
    [0, 1 / 3, 2 / 3, 1],
  )
  near(
    tileShares(10, () => 4.2, true),
    [0, 0.5, 1],
  )
  // Never fewer than one, however long the copy.
  near(
    tileShares(10, () => 50, true),
    [0, 1],
  )
  // Each copy as long as its width scales it where it starts.
  near(
    tileShares(10, (at) => (at < 0.5 ? 2 : 6), true),
    [0, 1 / 6, 1 / 3, 1 / 2, 1],
  )
  // Twenty at most, Unreal's landscape spline segment's.
  assert.equal(tileShares(1000, () => 1, true).length, 21)
  near(
    tileShares(10, () => 3, false),
    [0, 1],
  )
  assert.equal(tileShares(0, () => 3, true).length, 0)
})
