import test from 'node:test'
import assert from 'node:assert/strict'
import { rayTriangle, triangleRay } from './rayTriangle.ts'
import { DIRECTION, HALVES, ORIGIN } from './rayTriangle.fixture.ts'

test('a ray through the edge two triangles share meets one of them, never neither', () => {
  const ray = triangleRay(ORIGIN, DIRECTION)
  const met = HALVES.map((half) => rayTriangle(ray, half.flat(), 0, 1e-4, 50))
  assert.ok(
    met.some((t) => t < 50),
    `lost between its halves: ${met}`,
  )
})
