// The world's poses as one digest: the same world gives the same digest, a node moved by the least
// float or one node more another; the count of nodes leads it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { posesDigest } from './poses.ts'

/** A world of a camera and `nodes` nodes, each at its own height. */
function world(nodes = 3, moved = 0) {
  const matrix = (y: number) => ({
    elements: new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, y, 0, 1]),
  })
  const scene = Array.from({ length: nodes }, (_, i) => ({ matrixWorld: matrix(i + moved) }))
  return {
    camera: { matrixWorld: matrix(1.7) },
    scene: { traverse: (visit: (node: (typeof scene)[number]) => void) => scene.forEach(visit) },
  }
}

test('the same world gives the same digest; a node moved by the least float, or one more, another', () => {
  const digest = posesDigest(world())
  assert.equal(posesDigest(world()), digest)
  assert.match(digest, /^3:[0-9a-f]{32}$/)
  assert.notEqual(posesDigest(world(3, Number.EPSILON)), digest)
  assert.match(posesDigest(world(4)), /^4:/)
})
