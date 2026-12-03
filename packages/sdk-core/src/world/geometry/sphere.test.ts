import test from 'node:test'
import assert from 'node:assert/strict'
import { sphereArrays, turnPoint } from './sphere.ts'
import { near } from '../../../../math/src/float/near.fixture.ts'
import { HALF_PI } from '../../../../math/src/constants.ts'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'

/** What `near` allows: equal to ten places. */
const EPS = 1e-10

test('whole turns place cardinal axes exactly even before and after the first turn', () => {
  for (const offset of [-2, -1, 0, 1, 2]) {
    assert.deepEqual(turnPoint(offset), [1, 0])
    assert.deepEqual(turnPoint(offset + 0.25), [0, 1])
    assert.deepEqual(turnPoint(offset + 0.5), [-1, 0])
    assert.deepEqual(turnPoint(offset + 0.75), [0, -1])
  }
  near(turnPoint(1 / 8)[0], Math.SQRT1_2, 'turned point', EPS)
  near(turnPoint(1 / 8)[1], Math.SQRT1_2, 'turned point', EPS)
  near(turnPoint(0.25, HALF_PI, Math.PI)[0], -Math.SQRT1_2, 'turned point', EPS)
  near(turnPoint(0.25, HALF_PI, Math.PI)[1], Math.SQRT1_2, 'turned point', EPS)
  near(turnPoint(0.5, 0, Math.PI)[0], 0, 'turned point', EPS)
  near(turnPoint(0.5, 0, Math.PI)[1], 1, 'turned point', EPS)
})

test('offset sphere has exact poles and equator, unique nondegenerate outward faces and seam UVs', () => {
  const s = sphereArrays([2, -3, 5], 4, 4, 2)
  assert.deepEqual(
    s.positions,
    [
      2, 1, 5, 2, 1, 5, 2, 1, 5, 2, 1, 5, 2, 1, 5, 6, -3, 5, 2, -3, 9, -2, -3, 5, 2, -3, 1, 6, -3,
      5, 2, -7, 5, 2, -7, 5, 2, -7, 5, 2, -7, 5, 2, -7, 5,
    ],
  )
  near(
    s.normals,
    [
      0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, -1, 0, 0, 0, 0, -1, 1, 0, 0, 0,
      -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0,
    ],
    'normals',
    1e-12,
  )
  assert.deepEqual(
    s.uv,
    [
      0, 1, 0.25, 1, 0.5, 1, 0.75, 1, 1, 1, 0, 0.5, 0.25, 0.5, 0.5, 0.5, 0.75, 0.5, 1, 0.5, 0, 0,
      0.25, 0, 0.5, 0, 0.75, 0, 1, 0,
    ],
  )
  assert.deepEqual(
    s.indices,
    [0, 6, 5, 1, 7, 6, 2, 8, 7, 3, 9, 8, 5, 6, 11, 6, 7, 12, 7, 8, 13, 8, 9, 14],
  )
  assert.deepEqual(sphereArrays([2, -3, 5], 4, 4.8, 2.9), s)
  const defaultSphere = sphereArrays([1, 2, 3], 2)
  for (let i = 0; i < defaultSphere.positions.length; i += 3) {
    near(
      Math.hypot(
        defaultSphere.positions[i] - 1,
        defaultSphere.positions[i + 1] - 2,
        defaultSphere.positions[i + 2] - 3,
      ),
      2,
      'radius',
      EPS,
    )
    near(Math.hypot(...defaultSphere.normals.slice(i, i + 3)), 1, 'unit normal', EPS)
  }
})

test('a full arc starting away from zero rotates its first point by that offset', () => {
  const [x, y] = turnPoint(0, HALF_PI)
  assert.ok(Math.abs(x) < 1e-8)
  assert.equal(y, 1)
})

test('a part of a sphere: a dome down to its equator, a band between two latitudes, a wedge of longitudes', () => {
  const dome = sphereArrays([0, 0, 0], 1, 8, 4, { thetaLength: HALF_PI })
  const ys = dome.positions.filter((_, k) => k % 3 === 1)
  assert.ok(minOf(ys) > -1e-12 && maxOf(ys) === 1, 'the north half, from its pole')
  // Its pole row folds one triangle a column, its open rim keeps both.
  assert.equal(dome.indices.length / 3, 8 + 3 * 16)
  const band = sphereArrays([0, 0, 0], 1, 8, 4, { thetaStart: HALF_PI / 2, thetaLength: HALF_PI })
  assert.equal(band.indices.length / 3, 4 * 16, 'no pole: two triangles every quad')
  const wedge = sphereArrays([0, 0, 0], 1, 4, 2, { phiLength: HALF_PI })
  const xs = wedge.positions.filter((_, k) => k % 3 === 0),
    zs = wedge.positions.filter((_, k) => k % 3 === 2)
  assert.ok(minOf(xs) > -1e-12 && minOf(zs) > -1e-12, 'a quarter of longitudes')
  assert.deepEqual(sphereArrays([1, 2, 3], 2, 6, 3, {}), sphereArrays([1, 2, 3], 2, 6, 3), 'whole')
})
