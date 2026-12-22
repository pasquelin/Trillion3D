// Two coplanar placements of equal `renderOrder` show the one the scene placed later (`placedOrder.ts`), whatever order their
// roots joined the session in: an object waits outside the session while its classes compile (`classGate.ts`), and the one
// placed first joined last in a world of the own-depth proof, the winner changing with the compile's timing
// (`own-depth.gpu.ts`, `tie`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { translationList } from '../../../../math/src/matrix/matrix4.fixture.ts'
import { createCoplanarLayers } from './coplanarLayers.ts'
import { quad } from './coplanar.fixture.ts'
import { notePlaced, placedOrder } from './placedOrder.ts'

test('the placement the scene placed later is one layer up, though its root joined the session first', () => {
  const [first, second] = [{}, {}]
  notePlaced(first)
  notePlaced(second)
  // The roots by rank: the one placed second joined first.
  const nodes = [second, first]
  const faces = [quad(0, 0, 2, 1), quad(0.5, -0.5, 1.5, 1.5)]
  const layers = createCoplanarLayers({
    faces: (r) => faces[r],
    shown: () => 1,
    world: () => translationList(0, 0, 0),
    order: () => 0,
    drawnOver: () => false,
    placed: (r) => placedOrder(nodes[r]),
  })
  nodes.forEach((_, r) => layers.place(r))
  layers.flush(() => {})
  assert.deepEqual([layers.layerOf(0), layers.layerOf(1)], [1, 0])
})

test('a node placed again is placed after every other', () => {
  const [a, b] = [{}, {}]
  notePlaced(a)
  notePlaced(b)
  notePlaced(a)
  assert.ok(placedOrder(a) > placedOrder(b))
})
