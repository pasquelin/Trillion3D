// Two coplanar placements of equal `renderOrder` show the one the scene placed later (`placedSerial.ts`), whatever order their
// roots joined the session in: an object waits outside the session while its classes compile (`classGate.ts`), and the one
// placed first joined last in a world of the own-depth proof, the winner changing with the compile's timing
// (`own-depth.gpu.ts`, `tie`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { translationList } from '../../../../math/src/matrix/matrix4.fixture.ts'
import { createCoplanarLayers } from './coplanarLayers.ts'
import { quad } from './coplanar.fixture.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { enteredWorld, placedSerial } from './placedSerial.ts'

/** A node of no parent, as far as its number reads it. */
const node = () => ({ parent: null }) as unknown as Object3D

test('the placement the scene placed later is one layer up, though its root joined the session first', () => {
  const [first, second] = [node(), node()]
  enteredWorld(first)
  enteredWorld(second)
  // The roots by rank: the one placed second joined first.
  const nodes = [second, first]
  const faces = [quad(0, 0, 2, 1), quad(0.5, -0.5, 1.5, 1.5)]
  const layers = createCoplanarLayers({
    faces: (r) => faces[r],
    shown: () => 1,
    world: () => translationList(0, 0, 0),
    order: () => 0,
    drawnOver: () => false,
  })
  const keys = new Float64Array(2)
  nodes.forEach((node, r) => {
    placedSerial(keys, node)
    layers.place(r, keys[0], keys[1])
  })
  layers.flush(() => {})
  assert.deepEqual([layers.layerOf(0), layers.layerOf(1)], [1, 0])
})

test('a node placed again is placed after every other', () => {
  const [a, b] = [node(), node()]
  enteredWorld(a)
  enteredWorld(b)
  enteredWorld(a)
  const [again, other] = [new Float64Array(2), new Float64Array(2)]
  assert.ok(placedSerial(again, a) && placedSerial(other, b))
  assert.ok(again[0] > other[0])
})
