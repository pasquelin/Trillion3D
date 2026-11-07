import test from 'node:test'
import assert from 'node:assert/strict'
import { fittingDistance, framingFromBounds, frameBounds } from './framing.ts'
import { DEG2RAD } from '../../../math/src/constants.ts'
import { length3 } from '../../../math/src/vector/vector.ts'

test('framingFromBounds scales near with the bounding radius and has no centimetre floor', () => {
  const millimetre = framingFromBounds(0.02, 16 / 9)
  assert.ok(millimetre.near > 0)
  assert.ok(millimetre.near < 0.01)
  assert.equal(millimetre.far, 0.4)
  const metre = framingFromBounds(20, 1)
  assert.equal(metre.near, 0.002)
  assert.equal(metre.far, 400)
  const a = framingFromBounds(1, 1),
    b = framingFromBounds(10, 1)
  assert.ok(Math.abs(a.offset[0] * 10 - b.offset[0]) < 1e-12)
  assert.throws(() => framingFromBounds(0, 1))
  assert.throws(() => framingFromBounds(1, 0))
})

test("a box's sphere fits whole: its silhouette touches the narrower side of the view, never past it", () => {
  const halfAngle = (fov: number, aspect: number) => {
    const half = (fov / 2) * DEG2RAD
    return Math.min(half, Math.atan(Math.tan(half) * aspect))
  }
  for (const [fov, aspect] of [
    [55, 16 / 9],
    [50, 1],
    [55, 0.5],
    [90, 3],
  ]) {
    const distance = fittingDistance(2, aspect, fov)
    // The sphere seen from that distance spans the narrower half-angle exactly.
    assert.ok(
      Math.abs(Math.asin(2 / distance) - halfAngle(fov, aspect)) < 1e-12,
      `${fov} ${aspect}`,
    )
  }
  // A cube of 2 m about the origin under the field of a camera none was given, 50°: its eye is that
  // distance from its centre, its sphere's radius √3.
  const flat = Float64Array.of(-1, -1, -1, 1, 1, 1)
  const framed = frameBounds(flat, 1, 50)
  assert.ok(Math.abs(length3(...framed.position) - Math.sqrt(3) / Math.sin(25 * DEG2RAD)) < 1e-9)
  // However narrow the field, the far plane lies past the sphere.
  const narrow = framingFromBounds(1, 1, 2)
  assert.ok(narrow.far >= length3(...narrow.offset) + 1)
  // A field the camera clamps, as it draws it: a finite framing.
  for (const fov of [0, 180])
    assert.ok(Number.isFinite(length3(...framingFromBounds(1, 1, fov).offset)))
})
