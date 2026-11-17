// The convex hull in the plane (`convexHull.ts`): its corners counter-clockwise, each once, a point
// inside or on an edge left out. Mutant: the hull's end points kept twice (`convexHull` without
// its `pop`), red on the count.
import test from 'node:test'
import assert from 'node:assert/strict'
import { convexHull } from './convexHull.ts'

test('the hull of a square is its four corners, counter-clockwise; a point inside or on an edge is none of it', () => {
  const square: [number, number][] = [
    [0, 0],
    [4, 0],
    [4, 4],
    [0, 4],
  ]
  const hull = convexHull([[2, 2], ...square, [1, 3], [4, 2]])
  assert.deepEqual(hull, square)
  assert.ok(
    hull.every((corner) => square.includes(corner)),
    'the corners handed in',
  )
})
