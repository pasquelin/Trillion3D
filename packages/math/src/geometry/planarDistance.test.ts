import test from 'node:test'
import assert from 'node:assert/strict'
import { segmentDistance2, triangleDistance2 } from './planarDistance.ts'

test('a point’s distance to a segment: across it, or to the end it lies past', () => {
  assert.equal(segmentDistance2(1, 2, 0, 0, 4, 0), 2, 'across')
  assert.equal(segmentDistance2(7, 4, 0, 0, 4, 0), 5, 'past its end')
  assert.equal(segmentDistance2(3, 4, 0, 0, 0, 0), 5, 'a segment of no length is its point')
})

test('a point inside a triangle is at no distance, whichever its winding; outside, at its nearest edge', () => {
  const ccw = [0, 0, 4, 0, 0, 4],
    cw = [0, 0, 0, 4, 4, 0]
  assert.deepEqual([triangleDistance2(1, 1, ccw), triangleDistance2(1, 1, cw)], [0, 0])
  assert.equal(triangleDistance2(1, -3, ccw), 3, 'below its base')
  assert.equal(triangleDistance2(9, 0, [0, 0, 4, 0, 0, 4, 4, 0], 2), 5, 'read from an offset')
})
