import test from 'node:test'
import { assertGolden } from '../golden.fixture.ts'
import { rayTriangle, rayTriangleWithin, triangleRay } from './rayTriangle.ts'

test('the ray–triangle hit is the Rust twin’s, bit for bit', () => {
  assertGolden('ray_triangle', 'ray_triangle', (v) => {
    const far = v[16]
    const distance = rayTriangle(
      triangleRay(v.slice(0, 3), v.slice(3, 6)),
      v.slice(6, 15),
      0,
      v[15],
      far,
    )
    return Object.is(distance, far) ? [] : [distance]
  })
})

test('the hit read from a range and written over its far end is the Rust twin’s, the range kept on a miss', () => {
  assertGolden('ray_triangle', 'ray_triangle', (v) => {
    const range = Float64Array.of(v[15], v[16])
    const hit = rayTriangleWithin(
      triangleRay(v.slice(0, 3), v.slice(3, 6)),
      v.slice(6, 15),
      0,
      range,
    )
    // The near end never written; the far end written by a hit alone. A wrong range answers a
    // value no case holds.
    if (!Object.is(range[0], v[15])) return [Number.NaN, Number.NaN]
    if (!hit) return Object.is(range[1], v[16]) ? [] : [Number.NaN, Number.NaN]
    return [range[1]]
  })
})
